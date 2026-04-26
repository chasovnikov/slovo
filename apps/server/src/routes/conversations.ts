import type { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'node:crypto';

const conversationsRoutes: FastifyPluginAsync = async (fastify) => {
  // POST /conversations/direct
  // Get or create a 1-on-1 conversation with another user.
  fastify.post<{ Body: { userId: string } }>(
    '/direct',
    {
      onRequest: async (req, reply) => fastify.authenticate(req, reply),
      schema: {
        body: {
          type: 'object',
          required: ['userId'],
          properties: { userId: { type: 'string', format: 'uuid' } },
        },
      },
    },
    async (req) => {
      const myId = req.userId;
      const { userId: peerId } = req.body;

      if (myId === peerId) {
        return { conversationId: null }; // self-chat not supported
      }

      // Find existing direct conversation between the two users
      const existing = await fastify.db
        .selectFrom('conversations as c')
        .innerJoin('conversation_members as m1', (j) =>
          j.onRef('m1.conversation_id', '=', 'c.id')
           .on('m1.user_id', '=', myId)
           .on('m1.left_at', 'is', null))
        .innerJoin('conversation_members as m2', (j) =>
          j.onRef('m2.conversation_id', '=', 'c.id')
           .on('m2.user_id', '=', peerId)
           .on('m2.left_at', 'is', null))
        .select('c.id')
        .where('c.type', '=', 'direct')
        .executeTakeFirst();

      if (existing) return { conversationId: existing.id };

      // Create new conversation + add both members
      const conversationId = randomUUID();

      await fastify.db.transaction().execute(async (trx) => {
        await trx.insertInto('conversations').values({
          id: conversationId,
          type: 'direct',
          name: null,
          avatar_url: null,
          created_by: myId,
          created_at: new Date(),
          disappearing_timer: null,
        }).execute();

        await trx.insertInto('conversation_members').values([
          { conversation_id: conversationId, user_id: myId, joined_at: new Date(), left_at: null },
          { conversation_id: conversationId, user_id: peerId, joined_at: new Date(), left_at: null },
        ]).execute();
      });

      return { conversationId };
    },
  );

  // PATCH /conversations/:id/timer
  // Set disappearing message timer (seconds, null = off).
  fastify.patch<{ Params: { id: string }; Body: { seconds: number | null } }>(
    '/:id/timer',
    { onRequest: async (req, reply) => fastify.authenticate(req, reply) },
    async (req, reply) => {
      const { id: conversationId } = req.params;
      const { seconds } = req.body;

      // Verify membership
      const member = await fastify.db
        .selectFrom('conversation_members')
        .select('user_id')
        .where('conversation_id', '=', conversationId)
        .where('user_id', '=', req.userId)
        .where('left_at', 'is', null)
        .executeTakeFirst();

      if (!member) return reply.code(403).send({ error: 'Not a member' });

      await fastify.db
        .updateTable('conversations')
        .set({ disappearing_timer: seconds ?? null })
        .where('id', '=', conversationId)
        .execute();

      return { ok: true };
    },
  );
};

export default conversationsRoutes;
