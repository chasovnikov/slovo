import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import { db } from '../db/client.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: typeof db;
  }
}

const postgresPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.decorate('db', db);

  fastify.addHook('onClose', async () => {
    await db.destroy();
  });
};

export default fp(postgresPlugin, { name: 'postgres' });
