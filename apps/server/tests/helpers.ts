import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import rateLimit from '@fastify/rate-limit';
import postgresPlugin from '../src/plugins/postgres.js';
import redisPlugin from '../src/plugins/redis.js';
import jwtPlugin from '../src/plugins/jwt.js';
import routes from '../src/routes/index.js';

export async function buildApp() {
  const app = Fastify({ logger: false });

  await app.register(cors);
  await app.register(rateLimit, { max: 1000, timeWindow: '1 minute' });
  await app.register(postgresPlugin);
  await app.register(redisPlugin);
  await app.register(jwtPlugin);
  await app.register(websocket);

  app.get('/', async (_req, reply) => { reply.redirect('/api/v1/health'); });
  await app.register(routes, { prefix: '/api/v1' });

  await app.ready();
  return app;
}

export async function createTestUser(app: Awaited<ReturnType<typeof buildApp>>, phone = '79001234567') {
  const { hashPhone, hashCode } = await import('../src/services/crypto.js');
  const phoneHash = hashPhone(phone);

  // 1. Send code
  await app.inject({ method: 'POST', url: '/api/v1/auth/phone/send-code', payload: { phone } });

  // 2. Grab the verification for THIS phone and swap to a known code
  const knownCode = '123456';
  const newHash = await hashCode(knownCode);

  await app.db
    .updateTable('phone_verifications')
    .set({ code_hash: newHash, attempts: 0 })
    .where('phone_hash', '=', phoneHash)
    .execute();

  // 3. Verify
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/phone/verify',
    payload: { phone, code: knownCode },
  });

  const body = JSON.parse(res.body);
  if (res.statusCode !== 200) {
    throw new Error(`createTestUser failed: ${res.body}`);
  }

  return body as {
    isNewUser: boolean;
    accessToken: string;
    refreshToken: string;
    user: { id: string; displayName: string; username: string | null };
  };
}

export async function deleteTestUser(
  app: Awaited<ReturnType<typeof buildApp>>,
  phone: string,
) {
  const { hashPhone } = await import('../src/services/crypto.js');
  const phoneHash = hashPhone(phone);
  await app.db.deleteFrom('users').where('phone_hash', '=', phoneHash).execute();
  await app.db.deleteFrom('phone_verifications').where('phone_hash', '=', phoneHash).execute();
}
