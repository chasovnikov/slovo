import type { FastifyPluginAsync } from 'fastify';
import healthRoutes from './health.js';

// TODO (Step 1): register auth routes
// TODO (Step 1): register user routes
// TODO (Step 2): register signal key routes
// TODO (Step 5): register message/conversation routes

const routes: FastifyPluginAsync = async (fastify) => {
  await fastify.register(healthRoutes);
};

export default routes;
