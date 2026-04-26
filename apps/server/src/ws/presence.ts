import type { RedisClient } from '../plugins/redis.js';

const PRESENCE_TTL_SEC = 65; // slightly above keepalive interval (30s ping + buffer)
const KEY = (userId: string) => `presence:${userId}`;

export async function setOnline(redis: RedisClient, userId: string): Promise<void> {
  await redis.set(KEY(userId), '1', { EX: PRESENCE_TTL_SEC });
}

export async function setOffline(redis: RedisClient, userId: string): Promise<void> {
  await redis.del(KEY(userId));
}

export async function refreshPresence(redis: RedisClient, userId: string): Promise<void> {
  await redis.expire(KEY(userId), PRESENCE_TTL_SEC);
}

export async function getPresence(
  redis: RedisClient,
  userIds: string[],
): Promise<Record<string, boolean>> {
  if (userIds.length === 0) return {};
  const keys = userIds.map(KEY);
  const values = await redis.mGet(keys);
  return Object.fromEntries(userIds.map((id, i) => [id, values[i] === '1']));
}
