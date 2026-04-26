import fp from 'fastify-plugin';
import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import fastifyJwt from '@fastify/jwt';
import { config } from '../config.js';

export interface JwtAccessPayload {
  sub: string; // userId
  type: 'access';
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    userId: string;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtAccessPayload;
    user: JwtAccessPayload;
  }
}

const jwtPlugin: FastifyPluginAsync = async (fastify) => {
  await fastify.register(fastifyJwt, {
    secret: config.JWT_ACCESS_SECRET,
    sign: { expiresIn: config.JWT_ACCESS_TTL },
  });

  fastify.decorate(
    'authenticate',
    async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        await req.jwtVerify();
        if (req.user.type !== 'access') {
          reply.code(401).send({ error: 'Invalid token type' });
          return;
        }
        req.userId = req.user.sub;
      } catch {
        reply.code(401).send({ error: 'Unauthorized' });
      }
    },
  );
};

export default fp(jwtPlugin, { name: 'jwt' });
