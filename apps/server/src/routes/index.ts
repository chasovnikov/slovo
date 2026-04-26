import type { FastifyPluginAsync } from 'fastify';
import healthRoutes from './health.js';
import authRoutes from './auth.js';
import usersRoutes from './users.js';
import keysRoutes from './keys.js';
import wsRoute from './ws.js';

// TODO (Step 5): register message/conversation routes

const routes: FastifyPluginAsync = async (fastify) => {
  await fastify.register(healthRoutes);
  await fastify.register(authRoutes, { prefix: '/auth' });
  await fastify.register(usersRoutes, { prefix: '/users' });
  await fastify.register(keysRoutes, { prefix: '/keys' });
  await fastify.register(wsRoute);
};

export default routes;
