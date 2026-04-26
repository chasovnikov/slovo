import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { hashPhone } from '../services/crypto.js';

const updateProfileBody = z.object({
  displayName: z.string().min(1).max(64).optional(),
  bio: z.string().max(70).optional(),
  avatarUrl: z.string().url().optional().nullable(),
});

const setUsernameBody = z.object({
  username: z
    .string()
    .regex(/^[a-zA-Z0-9_]{3,32}$/, 'Username: 3–32 символа, только буквы/цифры/_')
    .optional()
    .nullable(),
});

const updatePrivacyBody = z.object({
  lastSeen: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  online: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  avatar: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  searchByUsername: z.boolean().optional(),
});

const usersRoutes: FastifyPluginAsync = async (fastify) => {
  // All user routes require auth (wrapper needed so decorator is resolved at call time)
  fastify.addHook('preHandler', async (req, reply) => fastify.authenticate(req, reply));

  // GET /users/me
  fastify.get('/me', async (req, reply) => {
    const user = await fastify.db
      .selectFrom('users')
      .selectAll()
      .where('id', '=', req.userId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();

    if (!user) return reply.code(404).send({ error: 'User not found' });

    return reply.send({
      id: user.id,
      displayName: user.display_name,
      username: user.username,
      avatarUrl: user.avatar_url,
      bio: user.bio,
      registrationId: user.registration_id,
      createdAt: user.created_at,
      privacy: {
        lastSeen: user.privacy_last_seen,
        online: user.privacy_online,
        avatar: user.privacy_avatar,
        searchByUsername: user.privacy_search_by_username,
      },
    });
  });

  // PATCH /users/me
  fastify.patch('/me', async (req, reply) => {
    const parsed = updateProfileBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten().fieldErrors });
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.displayName !== undefined) updates.display_name = parsed.data.displayName;
    if (parsed.data.bio !== undefined) updates.bio = parsed.data.bio;
    if (parsed.data.avatarUrl !== undefined) updates.avatar_url = parsed.data.avatarUrl;

    if (Object.keys(updates).length === 0) {
      return reply.code(400).send({ error: 'No fields to update' });
    }

    await fastify.db
      .updateTable('users')
      .set(updates)
      .where('id', '=', req.userId)
      .execute();

    return reply.code(200).send({ ok: true });
  });

  // PUT /users/me/username
  fastify.put('/me/username', async (req, reply) => {
    const parsed = setUsernameBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten().fieldErrors });
    }

    const username = parsed.data.username ?? null;

    if (username) {
      // Check uniqueness (case-insensitive via CITEXT)
      const existing = await fastify.db
        .selectFrom('users')
        .select('id')
        .where('username', '=', username)
        .where('id', '!=', req.userId)
        .executeTakeFirst();

      if (existing) {
        return reply.code(409).send({ error: 'Этот username уже занят.' });
      }
    }

    await fastify.db
      .updateTable('users')
      .set({ username })
      .where('id', '=', req.userId)
      .execute();

    return reply.code(200).send({ ok: true });
  });

  // PATCH /users/me/privacy
  fastify.patch('/me/privacy', async (req, reply) => {
    const parsed = updatePrivacyBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten().fieldErrors });
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.lastSeen !== undefined) updates.privacy_last_seen = parsed.data.lastSeen;
    if (parsed.data.online !== undefined) updates.privacy_online = parsed.data.online;
    if (parsed.data.avatar !== undefined) updates.privacy_avatar = parsed.data.avatar;
    if (parsed.data.searchByUsername !== undefined)
      updates.privacy_search_by_username = parsed.data.searchByUsername;

    if (Object.keys(updates).length === 0) {
      return reply.code(400).send({ error: 'No fields to update' });
    }

    await fastify.db
      .updateTable('users')
      .set(updates)
      .where('id', '=', req.userId)
      .execute();

    return reply.code(200).send({ ok: true });
  });

  // GET /users/search?username=...
  fastify.get(
    '/search',
    {
      config: { rateLimit: { max: config.RATE_LIMIT_SEARCH_PER_MIN, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const { username } = req.query as { username?: string };

      if (!username || username.length < 3) {
        return reply.code(400).send({ error: 'username query param required (min 3 chars)' });
      }

      const user = await fastify.db
        .selectFrom('users')
        .select(['id', 'display_name', 'username', 'avatar_url', 'bio', 'privacy_avatar'])
        .where('username', '=', username)
        .where('privacy_search_by_username', '=', true)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();

      if (!user) {
        return reply.code(404).send({ error: 'Пользователь не найден.' });
      }

      return reply.send({
        id: user.id,
        displayName: user.display_name,
        username: user.username,
        // Hide avatar if privacy = nobody
        avatarUrl: user.privacy_avatar !== 'nobody' ? user.avatar_url : null,
        bio: user.bio,
      });
    },
  );

  // POST /users/contacts/sync — hash-based contact matching
  fastify.post('/contacts/sync', async (req, reply) => {
    const parsed = z
      .object({ phoneHashes: z.array(z.string().length(64)).max(5000) })
      .safeParse(req.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: 'phoneHashes: array of SHA-256 hex strings (max 5000)' });
    }

    const { phoneHashes } = parsed.data;

    const matches = await fastify.db
      .selectFrom('users')
      .select(['id', 'display_name', 'username', 'avatar_url', 'phone_hash'])
      .where('phone_hash', 'in', phoneHashes)
      .where('deleted_at', 'is', null)
      .execute();

    return reply.send({
      contacts: matches.map((u) => ({
        id: u.id,
        displayName: u.display_name,
        username: u.username,
        avatarUrl: u.avatar_url,
        phoneHash: u.phone_hash,
      })),
    });
  });

  // DELETE /users/me — permanent account deletion
  fastify.delete('/me', async (req, reply) => {
    // Hard delete — not soft delete (per spec)
    // Cascade handles refresh_tokens, signal keys, messages etc.
    await fastify.db
      .deleteFrom('users')
      .where('id', '=', req.userId)
      .execute();

    return reply.code(200).send({ ok: true });
  });
};

export default usersRoutes;
