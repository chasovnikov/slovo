import { buildApp, deleteTestUser } from './helpers.js';

const TEST_PHONE = '79990000001';

describe('Auth API', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp();
    await deleteTestUser(app, TEST_PHONE);
  });

  afterAll(async () => {
    await deleteTestUser(app, TEST_PHONE);
    await app.close();
  });

  describe('POST /api/v1/auth/phone/send-code', () => {
    it('accepts a valid phone number', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/phone/send-code',
        payload: { phone: TEST_PHONE },
      });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ ok: true });
    });

    it('rejects invalid phone format', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/phone/send-code',
        payload: { phone: 'not-a-phone' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('creates a verification record in DB', async () => {
      const { hashPhone } = await import('../src/services/crypto.js');
      const phoneHash = hashPhone(TEST_PHONE);
      const rec = await app.db
        .selectFrom('phone_verifications')
        .selectAll()
        .where('phone_hash', '=', phoneHash)
        .executeTakeFirst();
      expect(rec).toBeDefined();
      expect(rec!.attempts).toBe(0);
    });
  });

  describe('POST /api/v1/auth/phone/verify', () => {
    let accessToken: string;
    let refreshToken: string;

    beforeAll(async () => {
      // Patch the stored code to a known value
      const { hashPhone, hashCode } = await import('../src/services/crypto.js');
      const phoneHash = hashPhone(TEST_PHONE);
      const knownHash = await hashCode('123456');
      await app.db
        .updateTable('phone_verifications')
        .set({ code_hash: knownHash })
        .where('phone_hash', '=', phoneHash)
        .execute();
    });

    it('rejects wrong code', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/phone/verify',
        payload: { phone: TEST_PHONE, code: '000000' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('accepts correct code and returns tokens', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/phone/verify',
        payload: { phone: TEST_PHONE, code: '123456' },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.accessToken).toBeDefined();
      expect(body.refreshToken).toBeDefined();
      expect(body.isNewUser).toBe(true);
      accessToken = body.accessToken;
      refreshToken = body.refreshToken;
    });

    it('code is consumed — second verify fails', async () => {
      // Re-send code
      await app.inject({
        method: 'POST',
        url: '/api/v1/auth/phone/send-code',
        payload: { phone: TEST_PHONE },
      });
      // Try wrong code 5 times to exhaust attempts
      const { hashPhone, hashCode } = await import('../src/services/crypto.js');
      const phoneHash = hashPhone(TEST_PHONE);
      await app.db
        .updateTable('phone_verifications')
        .set({ attempts: 5 })
        .where('phone_hash', '=', phoneHash)
        .execute();

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/phone/verify',
        payload: { phone: TEST_PHONE, code: '123456' },
      });
      expect(res.statusCode).toBe(429);
    });

    it('POST /auth/refresh returns new tokens', async () => {
      // First get fresh tokens
      await app.inject({ method: 'POST', url: '/api/v1/auth/phone/send-code', payload: { phone: TEST_PHONE } });
      const { hashPhone, hashCode } = await import('../src/services/crypto.js');
      const phoneHash = hashPhone(TEST_PHONE);
      const knownHash = await hashCode('123456');
      await app.db.updateTable('phone_verifications').set({ code_hash: knownHash, attempts: 0 }).where('phone_hash', '=', phoneHash).execute();
      const verifyRes = await app.inject({ method: 'POST', url: '/api/v1/auth/phone/verify', payload: { phone: TEST_PHONE, code: '123456' } });
      const { refreshToken: rt } = JSON.parse(verifyRes.body);

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/refresh',
        payload: { refreshToken: rt },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.accessToken).toBeDefined();
      expect(body.refreshToken).toBeDefined();
      expect(body.refreshToken).not.toBe(rt); // rotated
    });
  });
});
