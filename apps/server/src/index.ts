import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import rateLimit from '@fastify/rate-limit';
import { config } from './config.js';
import postgresPlugin from './plugins/postgres.js';
import redisPlugin from './plugins/redis.js';
import jwtPlugin from './plugins/jwt.js';
import s3Plugin from './plugins/s3.js';
import routes from './routes/index.js';

async function build() {
  const fastify = Fastify({
    logger: {
      level: config.NODE_ENV === 'production' ? 'warn' : 'info',
      // Never log request bodies — they may contain ciphertext/sensitive data
      serializers: {
        req: (req) => ({ method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    },
    trustProxy: true,
  });

  // Core plugins
  await fastify.register(cors, {
    origin: config.NODE_ENV === 'development',
    credentials: true,
  });

  await fastify.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
    redis: undefined, // set after redis plugin loads
  });

  await fastify.register(postgresPlugin);
  await fastify.register(redisPlugin);
  await fastify.register(jwtPlugin);
  await fastify.register(s3Plugin);
  await fastify.register(websocket);

  // Root redirect → useful when opening localhost in browser
  fastify.get('/', async (_req, reply) => {
    reply.redirect('/api/v1/health');
  });

  // Routes
  await fastify.register(routes, { prefix: '/api/v1' });

  return fastify;
}

async function start() {
  const app = await build();

  try {
    await app.listen({ port: config.PORT, host: config.HOST });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();

export { build };
