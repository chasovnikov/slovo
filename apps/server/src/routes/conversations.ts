import type { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'node:crypto';

const MAX_GROUP_MEMBERS = 8;

const conversationsRoutes: FastifyPluginAsync = async (fastify) => {
  // ── POST /conversations/direct ──────────────────────────────────────────────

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

      if (myId === peerId) return { conversationId: null };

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

  // ── POST /conversations/group ───────────────────────────────────────────────

  fastify.post<{ Body: { name: string; memberIds: string[] } }>(
    '/group',
    {
      onRequest: async (req, reply) => fastify.authenticate(req, reply),
      schema: {
        body: {
          type: 'object',
          required: ['name', 'memberIds'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 64 },
            memberIds: { type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: MAX_GROUP_MEMBERS - 1 },
          },
        },
      },
    },
    async (req, reply) => {
      const myId = req.userId;
      const { name, memberIds } = req.body;

      const uniqueIds = [...new Set([myId, ...memberIds.filter((id) => id !== myId)])];
      if (uniqueIds.length > MAX_GROUP_MEMBERS) {
        return reply.code(400).send({ error: `Max ${MAX_GROUP_MEMBERS} members` });
      }

      const conversationId = randomUUID();

      await fastify.db.transaction().execute(async (trx) => {
        await trx.insertInto('conversations').values({
          id: conversationId,
          type: 'group',
          name,
          avatar_url: null,
          created_by: myId,
          created_at: new Date(),
          disappearing_timer: null,
        }).execute();

        await trx.insertInto('conversation_members')
          .values(uniqueIds.map((uid) => ({
            conversation_id: conversationId,
            user_id: uid,
            joined_at: new Date(),
            left_at: null,
          })))
          .execute();
      });

      return { conversationId, name, memberIds: uniqueIds };
    },
  );

  // ── GET /conversations/:id ──────────────────────────────────────────────────

  fastify.get<{ Params: { id: string } }>(
    '/:id',
    { onRequest: async (req, reply) => fastify.authenticate(req, reply) },
    async (req, reply) => {
      const { id } = req.params;

      const conv = await fastify.db
        .selectFrom('conversations')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

      if (!conv) return reply.code(404).send({ error: 'Not found' });

      const members = await fastify.db
        .selectFrom('conversation_members as cm')
        .innerJoin('users as u', 'u.id', 'cm.user_id')
        .select(['u.id', 'u.display_name', 'u.avatar_url', 'u.username'])
        .where('cm.conversation_id', '=', id)
        .where('cm.left_at', 'is', null)
        .execute();

      // Verify requester is a member
      if (!members.some((m) => m.id === req.userId)) {
        return reply.code(403).send({ error: 'Not a member' });
      }

      return {
        id: conv.id,
        type: conv.type,
        name: conv.name,
        avatarUrl: conv.avatar_url,
        createdBy: conv.created_by,
        disappearingTimer: conv.disappearing_timer,
        members: members.map((m) => ({
          id: m.id,
          displayName: m.display_name,
          username: m.username,
          avatarUrl: m.avatar_url,
        })),
      };
    },
  );

  // ── PATCH /conversations/:id/info ───────────────────────────────────────────

  fastify.patch<{ Params: { id: string }; Body: { name?: string } }>(
    '/:id/info',
    { onRequest: async (req, reply) => fastify.authenticate(req, reply) },
    async (req, reply) => {
      const { id } = req.params;
      const { name } = req.body;

      const conv = await fastify.db
        .selectFrom('conversations')
        .select(['id', 'type', 'created_by'])
        .where('id', '=', id)
        .executeTakeFirst();

      if (!conv) return reply.code(404).send({ error: 'Not found' });
      if (conv.type !== 'group') return reply.code(400).send({ error: 'Not a group' });
      if (conv.created_by !== req.userId) return reply.code(403).send({ error: 'Only creator can edit' });

      await fastify.db
        .updateTable('conversations')
        .set({ ...(name ? { name } : {}) })
        .where('id', '=', id)
        .execute();

      return { ok: true };
    },
  );

  // ── POST /conversations/:id/members ────────────────────────────────────────

  fastify.post<{ Params: { id: string }; Body: { userId: string } }>(
    '/:id/members',
    { onRequest: async (req, reply) => fastify.authenticate(req, reply) },
    async (req, reply) => {
      const { id } = req.params;
      const { userId } = req.body;

      const conv = await fastify.db
        .selectFrom('conversations')
        .select(['id', 'type', 'created_by'])
        .where('id', '=', id)
        .executeTakeFirst();

      if (!conv) return reply.code(404).send({ error: 'Not found' });
      if (conv.type !== 'group') return reply.code(400).send({ error: 'Not a group' });
      if (conv.created_by !== req.userId) return reply.code(403).send({ error: 'Only creator can add members' });

      const count = await fastify.db
        .selectFrom('conversation_members')
        .select(fastify.db.fn.count<number>('user_id').as('cnt'))
        .where('conversation_id', '=', id)
        .where('left_at', 'is', null)
        .executeTakeFirst();

      if ((count?.cnt ?? 0) >= MAX_GROUP_MEMBERS) {
        return reply.code(400).send({ error: `Max ${MAX_GROUP_MEMBERS} members` });
      }

      await fastify.db
        .insertInto('conversation_members')
        .values({ conversation_id: id, user_id: userId, joined_at: new Date(), left_at: null })
        .onConflict((oc) => oc.columns(['conversation_id', 'user_id']).doUpdateSet({ left_at: null }))
        .execute();

      return { ok: true };
    },
  );

  // ── DELETE /conversations/:id/members/:userId ───────────────────────────────

  fastify.delete<{ Params: { id: string; userId: string } }>(
    '/:id/members/:userId',
    { onRequest: async (req, reply) => fastify.authenticate(req, reply) },
    async (req, reply) => {
      const { id, userId } = req.params;

      const conv = await fastify.db
        .selectFrom('conversations')
        .select(['id', 'created_by'])
        .where('id', '=', id)
        .executeTakeFirst();

      if (!conv) return reply.code(404).send({ error: 'Not found' });

      // Creator can remove anyone; members can remove themselves
      if (conv.created_by !== req.userId && userId !== req.userId) {
        return reply.code(403).send({ error: 'Forbidden' });
      }

      await fastify.db
        .updateTable('conversation_members')
        .set({ left_at: new Date() })
        .where('conversation_id', '=', id)
        .where('user_id', '=', userId)
        .execute();

      return { ok: true };
    },
  );

  // ── PATCH /conversations/:id/timer ──────────────────────────────────────────

  fastify.patch<{ Params: { id: string }; Body: { seconds: number | null } }>(
    '/:id/timer',
    { onRequest: async (req, reply) => fastify.authenticate(req, reply) },
    async (req, reply) => {
      const { id } = req.params;
      const { seconds } = req.body;

      const member = await fastify.db
        .selectFrom('conversation_members')
        .select('user_id')
        .where('conversation_id', '=', id)
        .where('user_id', '=', req.userId)
        .where('left_at', 'is', null)
        .executeTakeFirst();

      if (!member) return reply.code(403).send({ error: 'Not a member' });

      await fastify.db
        .updateTable('conversations')
        .set({ disappearing_timer: seconds ?? null })
        .where('id', '=', id)
        .execute();

      return { ok: true };
    },
  );
};

export default conversationsRoutes;
