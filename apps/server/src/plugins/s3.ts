import fp from 'fastify-plugin';
import { S3Client } from '@aws-sdk/client-s3';
import { config } from '../config.js';

declare module 'fastify' {
  interface FastifyInstance {
    s3: S3Client;
  }
}

export default fp(async (fastify) => {
  const s3 = new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY,
      secretAccessKey: config.S3_SECRET_KEY,
    },
    forcePathStyle: true, // required for MinIO
  });

  fastify.decorate('s3', s3);
  fastify.addHook('onClose', async () => s3.destroy());
});
