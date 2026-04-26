import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { sms } from '../services/sms.js';
import {
  hashPhone,
  hashToken,
  generateOtpCode,
  hashCode,
  verifyCode,
  generateRefreshToken,
} from '../services/crypto.js';

const sendCodeBody = z.object({
  phone: z
    .string()
    .regex(/^\d{10,15}$/, 'Номер телефона должен содержать 10–15 цифр без +'),
});

const verifyCodeBody = z.object({
  phone: z.string().regex(/^\d{10,15}$/),
  code: z.string().length(6),
});

const refreshBody = z.object({
  refreshToken: z.string().min(1),
});

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 5;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const authRoutes: FastifyPluginAsync = async (fastify) => {
  // POST /auth/phone/send-code
  fastify.post(
    '/phone/send-code',
    {
      config: { rateLimit: { max: config.RATE_LIMIT_SMS_PER_HOUR, timeWindow: '1 hour' } },
    },
    async (req, reply) => {
      const parsed = sendCodeBody.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten().fieldErrors });
      }
      const { phone } = parsed.data;
      const phoneHash = hashPhone(phone);

      // Delete any existing unexpired verification for this phone
      await fastify.db
        .deleteFrom('phone_verifications')
        .where('phone_hash', '=', phoneHash)
        .execute();

      const code = generateOtpCode();
      const codeHash = await hashCode(code);

      await fastify.db
        .insertInto('phone_verifications')
        .values({
          id: randomUUID(),
          phone_hash: phoneHash,
          code_hash: codeHash,
          attempts: 0,
          expires_at: new Date(Date.now() + OTP_TTL_MS),
          created_at: new Date(),
        })
        .execute();

      await sms.sendCode(phone, code);

      return reply.code(200).send({ ok: true });
    },
  );

  // POST /auth/phone/verify
  fastify.post('/phone/verify', async (req, reply) => {
    const parsed = verifyCodeBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten().fieldErrors });
    }
    const { phone, code } = parsed.data;
    const phoneHash = hashPhone(phone);

    const verification = await fastify.db
      .selectFrom('phone_verifications')
      .selectAll()
      .where('phone_hash', '=', phoneHash)
      .where('expires_at', '>', new Date())
      .orderBy('created_at', 'desc')
      .limit(1)
      .executeTakeFirst();

    if (!verification) {
      return reply.code(400).send({ error: 'Код не найден или истёк. Запросите новый.' });
    }

    if (verification.attempts >= MAX_ATTEMPTS) {
      return reply.code(429).send({ error: 'Превышено число попыток. Запросите новый код.' });
    }

    // Increment attempt count first to prevent timing attacks
    await fastify.db
      .updateTable('phone_verifications')
      .set({ attempts: verification.attempts + 1 })
      .where('id', '=', verification.id)
      .execute();

    const valid = await verifyCode(code, verification.code_hash);
    if (!valid) {
      return reply.code(400).send({ error: 'Неверный код.' });
    }

    // Code is valid — delete it
    await fastify.db
      .deleteFrom('phone_verifications')
      .where('id', '=', verification.id)
      .execute();

    // Look up or create user
    let user = await fastify.db
      .selectFrom('users')
      .selectAll()
      .where('phone_hash', '=', phoneHash)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();

    const isNewUser = !user;

    if (!user) {
      const userId = randomUUID();
      await fastify.db
        .insertInto('users')
        .values({
          id: userId,
          phone_hash: phoneHash,
          username: null,
          display_name: '',
          avatar_url: null,
          bio: null,
          registration_id: Math.floor(Math.random() * 16383) + 1,
          privacy_last_seen: 'contacts',
          privacy_online: 'contacts',
          privacy_avatar: 'contacts',
          privacy_search_by_username: false,
          cloud_password_hash: null,
          cloud_password_hint: null,
          created_at: new Date(),
          deleted_at: null,
        })
        .execute();

      user = await fastify.db
        .selectFrom('users')
        .selectAll()
        .where('id', '=', userId)
        .executeTakeFirstOrThrow();
    }

    const tokens = await issueTokens(fastify, user.id);

    return reply.code(200).send({
      isNewUser,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: serializeUser(user),
    });
  });

  // POST /auth/refresh
  fastify.post('/refresh', async (req, reply) => {
    const parsed = refreshBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'refreshToken required' });
    }

    const tokenHash = hashToken(parsed.data.refreshToken);

    const stored = await fastify.db
      .selectFrom('refresh_tokens')
      .selectAll()
      .where('token_hash', '=', tokenHash)
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', new Date())
      .executeTakeFirst();

    if (!stored) {
      return reply.code(401).send({ error: 'Invalid or expired refresh token' });
    }

    // Rotate: revoke old, issue new
    await fastify.db
      .updateTable('refresh_tokens')
      .set({ revoked_at: new Date() })
      .where('id', '=', stored.id)
      .execute();

    const tokens = await issueTokens(fastify, stored.user_id);

    return reply.code(200).send(tokens);
  });

  // POST /auth/logout
  fastify.post(
    '/logout',
    { preHandler: fastify.authenticate },
    async (req, reply) => {
      const parsed = refreshBody.safeParse(req.body);
      if (parsed.success) {
        const tokenHash = hashToken(parsed.data.refreshToken);
        await fastify.db
          .updateTable('refresh_tokens')
          .set({ revoked_at: new Date() })
          .where('token_hash', '=', tokenHash)
          .where('user_id', '=', req.userId)
          .execute();
      }
      return reply.code(200).send({ ok: true });
    },
  );
};

async function issueTokens(
  fastify: Parameters<FastifyPluginAsync>[0],
  userId: string,
): Promise<{ accessToken: string; refreshToken: string }> {
  const accessToken = fastify.jwt.sign({ sub: userId, type: 'access' });

  const refreshToken = generateRefreshToken();
  const tokenHash = hashToken(refreshToken);

  await fastify.db
    .insertInto('refresh_tokens')
    .values({
      id: randomUUID(),
      user_id: userId,
      token_hash: tokenHash,
      device_name: null,
      created_at: new Date(),
      expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      revoked_at: null,
    })
    .execute();

  return { accessToken, refreshToken };
}

function serializeUser(user: {
  id: string;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
  bio: string | null;
}) {
  return {
    id: user.id,
    displayName: user.display_name,
    username: user.username,
    avatarUrl: user.avatar_url,
    bio: user.bio,
  };
}

export default authRoutes;
