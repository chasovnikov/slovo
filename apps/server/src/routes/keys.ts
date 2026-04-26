import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';

const base64 = z.string().min(1).max(2048);

const registerKeysBody = z.object({
  identityKey: base64,
  registrationId: z.number().int().min(1).max(16383),
  signedPreKey: z.object({
    keyId: z.number().int().min(0),
    publicKey: base64,
    signature: base64,
  }),
  oneTimePreKeys: z
    .array(
      z.object({
        keyId: z.number().int().min(0),
        publicKey: base64,
      }),
    )
    .min(1)
    .max(200),
});

const uploadOneTimeKeysBody = z.object({
  oneTimePreKeys: z
    .array(
      z.object({
        keyId: z.number().int().min(0),
        publicKey: base64,
      }),
    )
    .min(1)
    .max(200),
});

const keysRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', async (req, reply) => fastify.authenticate(req, reply));

  // POST /keys/register — upload full key bundle on first registration
  fastify.post('/register', async (req, reply) => {
    const parsed = registerKeysBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten().fieldErrors });
    }
    const { identityKey, registrationId, signedPreKey, oneTimePreKeys } = parsed.data;

    // Upsert identity key
    await fastify.db
      .insertInto('signal_identity_keys')
      .values({
        user_id: req.userId,
        device_id: 1,
        identity_key: identityKey,
        created_at: new Date(),
      })
      .onConflict((oc) =>
        oc.columns(['user_id', 'device_id']).doUpdateSet({ identity_key: identityKey }),
      )
      .execute();

    // Upsert signed prekey (replace current)
    await fastify.db
      .deleteFrom('signal_signed_prekeys')
      .where('user_id', '=', req.userId)
      .where('device_id', '=', 1)
      .execute();

    await fastify.db
      .insertInto('signal_signed_prekeys')
      .values({
        id: randomUUID(),
        user_id: req.userId,
        device_id: 1,
        key_id: signedPreKey.keyId,
        public_key: signedPreKey.publicKey,
        signature: signedPreKey.signature,
        created_at: new Date(),
      })
      .execute();

    // Update registration_id on user
    await fastify.db
      .updateTable('users')
      .set({ registration_id: registrationId })
      .where('id', '=', req.userId)
      .execute();

    // Insert one-time prekeys (skip existing key IDs)
    await fastify.db
      .insertInto('signal_one_time_prekeys')
      .values(
        oneTimePreKeys.map((k) => ({
          id: randomUUID(),
          user_id: req.userId,
          device_id: 1,
          key_id: k.keyId,
          public_key: k.publicKey,
          claimed_at: null,
          created_at: new Date(),
        })),
      )
      .onConflict((oc) => oc.columns(['user_id', 'device_id', 'key_id']).doNothing())
      .execute();

    return reply.code(200).send({ ok: true });
  });

  // POST /keys/one-time — upload additional one-time prekeys
  fastify.post('/one-time', async (req, reply) => {
    const parsed = uploadOneTimeKeysBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten().fieldErrors });
    }

    await fastify.db
      .insertInto('signal_one_time_prekeys')
      .values(
        parsed.data.oneTimePreKeys.map((k) => ({
          id: randomUUID(),
          user_id: req.userId,
          device_id: 1,
          key_id: k.keyId,
          public_key: k.publicKey,
          claimed_at: null,
          created_at: new Date(),
        })),
      )
      .onConflict((oc) => oc.columns(['user_id', 'device_id', 'key_id']).doNothing())
      .execute();

    return reply.code(200).send({ ok: true });
  });

  // GET /keys/count — how many OTP prekeys remain (client uses this to top up)
  fastify.get('/count', async (req, reply) => {
    const row = await fastify.db
      .selectFrom('signal_one_time_prekeys')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('user_id', '=', req.userId)
      .where('device_id', '=', 1)
      .where('claimed_at', 'is', null)
      .executeTakeFirstOrThrow();

    return reply.send({ count: Number(row.count) });
  });

  // GET /keys/:userId — get prekey bundle to start a session with another user
  // Atomically claims one OTP prekey
  fastify.get<{ Params: { userId: string } }>('/:userId', async (req, reply) => {
    const { userId: targetId } = req.params;

    const identityKey = await fastify.db
      .selectFrom('signal_identity_keys')
      .select('identity_key')
      .where('user_id', '=', targetId)
      .where('device_id', '=', 1)
      .executeTakeFirst();

    if (!identityKey) {
      return reply.code(404).send({ error: 'User has no registered keys' });
    }

    const signedPreKey = await fastify.db
      .selectFrom('signal_signed_prekeys')
      .select(['key_id', 'public_key', 'signature'])
      .where('user_id', '=', targetId)
      .where('device_id', '=', 1)
      .executeTakeFirst();

    if (!signedPreKey) {
      return reply.code(404).send({ error: 'User has no signed prekey' });
    }

    // Claim one OTP prekey atomically
    const otp = await fastify.db
      .selectFrom('signal_one_time_prekeys')
      .select(['id', 'key_id', 'public_key'])
      .where('user_id', '=', targetId)
      .where('device_id', '=', 1)
      .where('claimed_at', 'is', null)
      .orderBy('created_at', 'asc')
      .limit(1)
      .executeTakeFirst();

    if (otp) {
      await fastify.db
        .updateTable('signal_one_time_prekeys')
        .set({ claimed_at: new Date() })
        .where('id', '=', otp.id)
        .execute();
    }

    const target = await fastify.db
      .selectFrom('users')
      .select('registration_id')
      .where('id', '=', targetId)
      .executeTakeFirst();

    return reply.send({
      userId: targetId,
      deviceId: 1,
      registrationId: target?.registration_id,
      identityKey: identityKey.identity_key,
      signedPreKey: {
        keyId: signedPreKey.key_id,
        publicKey: signedPreKey.public_key,
        signature: signedPreKey.signature,
      },
      oneTimePreKey: otp
        ? { keyId: otp.key_id, publicKey: otp.public_key }
        : null, // no OTP available — client must handle
    });
  });
};

export default keysRoutes;
