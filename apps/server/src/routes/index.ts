import type { FastifyPluginAsync } from 'fastify';
import healthRoutes from './health.js';
import authRoutes from './auth.js';
import usersRoutes from './users.js';
import keysRoutes from './keys.js';
import conversationsRoutes from './conversations.js';
import mediaRoutes from './media.js';
import notificationsRoutes from './notifications.js';
import wsRoute from './ws.js';

const routes: FastifyPluginAsync = async (fastify) => {
  await fastify.register(healthRoutes);
  await fastify.register(authRoutes, { prefix: '/auth' });
  await fastify.register(usersRoutes, { prefix: '/users' });
  await fastify.register(keysRoutes, { prefix: '/keys' });
  await fastify.register(conversationsRoutes, { prefix: '/conversations' });
  await fastify.register(mediaRoutes, { prefix: '/media' });
  await fastify.register(notificationsRoutes, { prefix: '/notifications' });
  await fastify.register(wsRoute);
};

export default routes;
