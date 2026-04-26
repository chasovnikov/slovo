import type { FastifyPluginAsync } from 'fastify';
import { handleConnection } from '../ws/handler.js';

const wsRoute: FastifyPluginAsync = async (fastify) => {
  // WebSocket endpoint: ws://host/api/v1/ws?token=<accessToken>
  fastify.get('/ws', { websocket: true }, async (socket, req) => {
    const token = (req.query as Record<string, string>)['token'];

    if (!token) {
      socket.close(1008, 'Missing token');
      return;
    }

    let userId: string;
    try {
      const payload = fastify.jwt.verify<{ sub: string; type: string }>(token);
      if (payload.type !== 'access') throw new Error('Wrong token type');
      userId = payload.sub;
    } catch {
      socket.close(1008, 'Unauthorized');
      return;
    }

    await handleConnection(socket, userId, fastify);
  });
};

export default wsRoute;
