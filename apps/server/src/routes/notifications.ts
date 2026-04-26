import type { FastifyPluginAsync } from 'fastify';

const notificationsRoutes: FastifyPluginAsync = async (fastify) => {
  // ── POST /notifications/token ──────────────────────────────────────────────

  fastify.post<{ Body: { token: string; platform: 'ios' | 'android' | 'web' } }>(
    '/token',
    {
      onRequest: async (req, reply) => fastify.authenticate(req, reply),
      schema: {
        body: {
          type: 'object',
          required: ['token', 'platform'],
          properties: {
            token: { type: 'string', minLength: 1, maxLength: 300 },
            platform: { type: 'string', enum: ['ios', 'android', 'web'] },
          },
        },
      },
    },
    async (req) => {
      const { token, platform } = req.body;

      await fastify.db
        .insertInto('device_tokens')
        .values({ user_id: req.userId, token, platform, updated_at: new Date() })
        .onConflict((oc) =>
          oc.columns(['user_id', 'token']).doUpdateSet({ platform, updated_at: new Date() }),
        )
        .execute();

      return { ok: true };
    },
  );

  // ── DELETE /notifications/token ────────────────────────────────────────────

  fastify.delete<{ Body: { token: string } }>(
    '/token',
    {
      onRequest: async (req, reply) => fastify.authenticate(req, reply),
      schema: {
        body: {
          type: 'object',
          required: ['token'],
          properties: { token: { type: 'string' } },
        },
      },
    },
    async (req) => {
      await fastify.db
        .deleteFrom('device_tokens')
        .where('user_id', '=', req.userId)
        .where('token', '=', req.body.token)
        .execute();

      return { ok: true };
    },
  );
};

export default notificationsRoutes;
