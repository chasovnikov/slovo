import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import { createClient } from 'redis';
import { config } from '../config.js';

export type RedisClient = ReturnType<typeof createClient>;

declare module 'fastify' {
  interface FastifyInstance {
    redis: RedisClient;
  }
}

const redisPlugin: FastifyPluginAsync = async (fastify) => {
  const client = createClient({ url: config.REDIS_URL });

  client.on('error', (err) => {
    fastify.log.error({ err }, 'Redis error');
  });

  await client.connect();

  fastify.decorate('redis', client);

  fastify.addHook('onClose', async () => {
    await client.quit();
  });
};

export default fp(redisPlugin, { name: 'redis' });
