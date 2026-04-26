import { buildApp, createTestUser, deleteTestUser } from './helpers.js';

const PHONE_A = '79990000010';
const PHONE_B = '79990000011';

const mockKeyBundle = {
  identityKey: Buffer.from('identity-key-mock-32bytes-padding!!').toString('base64'),
  registrationId: 1234,
  signedPreKey: {
    keyId: 1,
    publicKey: Buffer.from('signed-prekey-mock-32bytes-padding!').toString('base64'),
    signature: Buffer.from('signature-mock-64bytes-padding-padding-padding-padding-padding---').toString('base64'),
  },
  oneTimePreKeys: Array.from({ length: 5 }, (_, i) => ({
    keyId: i + 1,
    publicKey: Buffer.from(`otp-key-${i}-mock-32bytes-padding!!!`).toString('base64'),
  })),
};

describe('Signal Keys API', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let tokenA: string;
  let tokenB: string;
  let userAId: string;

  beforeAll(async () => {
    app = await buildApp();
    await deleteTestUser(app, PHONE_A);
    await deleteTestUser(app, PHONE_B);

    const sessionA = await createTestUser(app, PHONE_A);
    tokenA = sessionA.accessToken;
    userAId = sessionA.user.id;

    const sessionB = await createTestUser(app, PHONE_B);
    tokenB = sessionB.accessToken;
  });

  afterAll(async () => {
    await deleteTestUser(app, PHONE_A);
    await deleteTestUser(app, PHONE_B);
    await app.close();
  });

  describe('POST /api/v1/keys/register', () => {
    it('registers a full key bundle', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/keys/register',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: mockKeyBundle,
      });
      expect(res.statusCode).toBe(200);
    });

    it('requires auth', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/keys/register',
        payload: mockKeyBundle,
      });
      expect(res.statusCode).toBe(401);
    });

    it('rejects invalid payload', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/keys/register',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { identityKey: '' },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /api/v1/keys/count', () => {
    it('returns count of unclaimed OTP keys', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/keys/count',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.count).toBe(5);
    });
  });

  describe('POST /api/v1/keys/one-time', () => {
    it('uploads additional OTP keys', async () => {
      const extra = Array.from({ length: 3 }, (_, i) => ({
        keyId: 100 + i,
        publicKey: Buffer.from(`extra-key-${i}-mock-32bytes-pad!!!`).toString('base64'),
      }));

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/keys/one-time',
        headers: { authorization: `Bearer ${tokenA}` },
        payload: { oneTimePreKeys: extra },
      });
      expect(res.statusCode).toBe(200);

      const countRes = await app.inject({
        method: 'GET',
        url: '/api/v1/keys/count',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(JSON.parse(countRes.body).count).toBe(8); // 5 + 3
    });
  });

  describe('GET /api/v1/keys/:userId', () => {
    it('returns prekey bundle and claims one OTP key', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/keys/${userAId}`,
        headers: { authorization: `Bearer ${tokenB}` },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.identityKey).toBeDefined();
      expect(body.signedPreKey).toBeDefined();
      expect(body.oneTimePreKey).not.toBeNull();
      expect(body.registrationId).toBe(1234);
    });

    it('OTP count decreases after claim', async () => {
      const countRes = await app.inject({
        method: 'GET',
        url: '/api/v1/keys/count',
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(JSON.parse(countRes.body).count).toBe(7); // 8 - 1 claimed
    });

    it('returns 404 for user with no keys', async () => {
      const sessionB = await createTestUser(app, PHONE_B);
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/keys/${sessionB.user.id}`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      // B has no keys registered
      expect(res.statusCode).toBe(404);
    });
  });
});
