import { Expo, type ExpoPushMessage } from 'expo-server-sdk';
import type { Kysely } from 'kysely';
import type { Database } from '../db/schema.js';

const expo = new Expo();

interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  badge?: number;
}

/** Send a push notification to all registered devices of a user. */
export async function pushToUser(
  db: Kysely<Database>,
  userId: string,
  payload: PushPayload,
): Promise<void> {
  const rows = await db
    .selectFrom('device_tokens')
    .select('token')
    .where('user_id', '=', userId)
    .execute();

  if (rows.length === 0) return;

  const messages: ExpoPushMessage[] = rows
    .filter((r) => Expo.isExpoPushToken(r.token))
    .map((r) => {
      const msg: ExpoPushMessage = {
        to: r.token,
        title: payload.title,
        body: payload.body,
        sound: 'default',
        priority: 'high',
      };
      if (payload.data !== undefined) msg.data = payload.data;
      if (payload.badge !== undefined) msg.badge = payload.badge;
      return msg;
    });

  if (messages.length === 0) return;

  // Fire-and-forget; errors are non-critical
  const chunks = expo.chunkPushNotifications(messages);
  for (const chunk of chunks) {
    expo.sendPushNotificationsAsync(chunk).catch(() => {});
  }
}
