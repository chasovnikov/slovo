import type { FastifyPluginAsync } from 'fastify';
import { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';

const ALLOWED_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'video/mp4', 'video/quicktime', 'video/webm',
  'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/webm', 'audio/aac',
  'application/pdf', 'application/zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream', // encrypted blob — we don't validate content
]);

const MAX_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
const URL_TTL_SECONDS = 300; // 5 min

const mediaRoutes: FastifyPluginAsync = async (fastify) => {
  // POST /media/presign-upload
  // Returns a presigned PUT URL. Client encrypts the file client-side before uploading.
  fastify.post<{
    Body: { mimeType: string; sizeBytes: number; filename?: string };
  }>(
    '/presign-upload',
    {
      onRequest: async (req, reply) => fastify.authenticate(req, reply),
      schema: {
        body: {
          type: 'object',
          required: ['mimeType', 'sizeBytes'],
          properties: {
            mimeType: { type: 'string' },
            sizeBytes: { type: 'number', minimum: 1, maximum: MAX_SIZE_BYTES },
            filename: { type: 'string' },
          },
        },
      },
    },
    async (req, reply) => {
      const { mimeType, sizeBytes, filename } = req.body;

      if (!ALLOWED_TYPES.has(mimeType)) {
        return reply.code(415).send({ error: 'Unsupported media type' });
      }
      if (sizeBytes > MAX_SIZE_BYTES) {
        return reply.code(413).send({ error: 'File too large (max 100 MB)' });
      }

      // Object key: userId/uuid — namespaced for easy cleanup
      const objectKey = `${req.userId}/${randomUUID()}`;

      const command = new PutObjectCommand({
        Bucket: config.S3_BUCKET,
        Key: objectKey,
        ContentType: 'application/octet-stream', // always octet-stream (encrypted blob)
        ContentLength: sizeBytes,
        Metadata: {
          'original-type': mimeType,
          ...(filename ? { filename } : {}),
        },
      });

      const uploadUrl = await getSignedUrl(fastify.s3, command, {
        expiresIn: URL_TTL_SECONDS,
      });

      return { uploadUrl, objectKey };
    },
  );

  // GET /media/presign-download/:key
  // Returns a presigned GET URL. Client downloads and decrypts locally.
  fastify.get<{ Params: { '*': string } }>(
    '/presign-download/*',
    { onRequest: async (req, reply) => fastify.authenticate(req, reply) },
    async (req) => {
      const objectKey = req.params['*'];

      const command = new GetObjectCommand({
        Bucket: config.S3_BUCKET,
        Key: objectKey,
      });

      const downloadUrl = await getSignedUrl(fastify.s3, command, {
        expiresIn: URL_TTL_SECONDS,
      });

      return { downloadUrl };
    },
  );

  // DELETE /media/:key — called when message is deleted
  fastify.delete<{ Params: { '*': string } }>(
    '/*',
    { onRequest: async (req, reply) => fastify.authenticate(req, reply) },
    async (req) => {
      const objectKey = req.params['*'];

      // Only allow deleting own objects
      if (!objectKey.startsWith(`${req.userId}/`)) {
        return { ok: false };
      }

      await fastify.s3.send(new DeleteObjectCommand({
        Bucket: config.S3_BUCKET,
        Key: objectKey,
      }));

      return { ok: true };
    },
  );
};

export default mediaRoutes;
