import { buildApp, createTestUser, deleteTestUser } from './helpers.js';

const TEST_PHONE = '79990000002';
const TEST_PHONE_2 = '79990000003';

describe('Users API', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let accessToken: string;
  let userId: string;

  beforeAll(async () => {
    app = await buildApp();
    await deleteTestUser(app, TEST_PHONE);
    await deleteTestUser(app, TEST_PHONE_2);

    const session = await createTestUser(app, TEST_PHONE);
    accessToken = session.accessToken;
    userId = session.user.id;
  });

  afterAll(async () => {
    await deleteTestUser(app, TEST_PHONE);
    await deleteTestUser(app, TEST_PHONE_2);
    await app.close();
  });

  describe('GET /api/v1/users/me', () => {
    it('returns own profile', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${accessToken}` },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.id).toBe(userId);
      expect(body.privacy).toBeDefined();
    });

    it('rejects unauthenticated requests', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/users/me' });
      expect(res.statusCode).toBe(401);
    });
  });

  describe('PATCH /api/v1/users/me', () => {
    it('updates display name and bio', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { displayName: 'Тест Юзер', bio: 'Моя короткая биография' },
      });
      expect(res.statusCode).toBe(200);

      const profile = await app.inject({
        method: 'GET',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${accessToken}` },
      });
      const body = JSON.parse(profile.body);
      expect(body.displayName).toBe('Тест Юзер');
      expect(body.bio).toBe('Моя короткая биография');
    });

    it('rejects bio longer than 70 chars', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { bio: 'а'.repeat(71) },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('PUT /api/v1/users/me/username', () => {
    it('sets a valid username', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/v1/users/me/username',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { username: 'test_user_slovo' },
      });
      expect(res.statusCode).toBe(200);
    });

    it('rejects invalid username format', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/v1/users/me/username',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { username: 'ab' }, // too short
      });
      expect(res.statusCode).toBe(400);
    });

    it('rejects duplicate username', async () => {
      // Create second user and try same username
      const session2 = await createTestUser(app, TEST_PHONE_2);
      const res = await app.inject({
        method: 'PUT',
        url: '/api/v1/users/me/username',
        headers: { authorization: `Bearer ${session2.accessToken}` },
        payload: { username: 'test_user_slovo' },
      });
      expect(res.statusCode).toBe(409);
    });
  });

  describe('PATCH /api/v1/users/me/privacy', () => {
    it('updates privacy settings', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/v1/users/me/privacy',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { searchByUsername: true, lastSeen: 'nobody' },
      });
      expect(res.statusCode).toBe(200);

      const profile = await app.inject({
        method: 'GET',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${accessToken}` },
      });
      const body = JSON.parse(profile.body);
      expect(body.privacy.searchByUsername).toBe(true);
      expect(body.privacy.lastSeen).toBe('nobody');
    });
  });

  describe('GET /api/v1/users/search', () => {
    it('finds user with searchByUsername=true', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/users/search?username=test_user_slovo',
        headers: { authorization: `Bearer ${accessToken}` },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.username).toBe('test_user_slovo');
    });

    it('returns 404 if user disabled search', async () => {
      // Disable search
      await app.inject({
        method: 'PATCH',
        url: '/api/v1/users/me/privacy',
        headers: { authorization: `Bearer ${accessToken}` },
        payload: { searchByUsername: false },
      });

      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/users/search?username=test_user_slovo',
        headers: { authorization: `Bearer ${accessToken}` },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('DELETE /api/v1/users/me', () => {
    it('deletes account permanently', async () => {
      const tempSession = await createTestUser(app, '79990000099');
      const res = await app.inject({
        method: 'DELETE',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${tempSession.accessToken}` },
      });
      expect(res.statusCode).toBe(200);

      // Verify gone from DB
      const check = await app.db
        .selectFrom('users')
        .select('id')
        .where('id', '=', tempSession.user.id)
        .executeTakeFirst();
      expect(check).toBeUndefined();
    });
  });
});
