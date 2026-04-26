import { buildApp, createTestUser, deleteTestUser } from './helpers.js';

const PHONE_A = '79990000020';
const PHONE_B = '79990000021';

describe('WebSocket', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let userBId: string;

  beforeAll(async () => {
    app = await buildApp();
    await deleteTestUser(app, PHONE_A);
    await deleteTestUser(app, PHONE_B);

    await createTestUser(app, PHONE_A);

    const sessionB = await createTestUser(app, PHONE_B);
    userBId = sessionB.user.id;
  });

  afterAll(async () => {
    await deleteTestUser(app, PHONE_A);
    await deleteTestUser(app, PHONE_B);
    await app.close();
  });

  // Note: inject() doesn't do a real WebSocket upgrade, so auth errors appear as
  // 400/401/404/426 depending on Fastify internals. Real WS auth is tested e2e.
  it('rejects HTTP request to WS endpoint without token', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/ws' });
    // Not a successful 200 — any non-2xx is acceptable
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('presence key absent in Redis when user has never connected', async () => {
    const online = await app.redis.get(`presence:${userBId}`);
    expect(online).toBeNull();
  });

  it('presence key set after manual setOnline', async () => {
    const { setOnline, setOffline } = await import('../src/ws/presence.js');
    await setOnline(app.redis, userBId);
    const online = await app.redis.get(`presence:${userBId}`);
    expect(online).toBe('1');

    await setOffline(app.redis, userBId);
    const gone = await app.redis.get(`presence:${userBId}`);
    expect(gone).toBeNull();
  });

  it('getPresence returns correct statuses for multiple users', async () => {
    const { setOnline, setOffline, getPresence } = await import('../src/ws/presence.js');
    await setOnline(app.redis, userBId);

    const result = await getPresence(app.redis, [userBId, 'non-existent-id']);
    expect(result[userBId]).toBe(true);
    expect(result['non-existent-id']).toBe(false);

    await setOffline(app.redis, userBId);
  });
});
