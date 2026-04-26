import type { FastifyInstance } from 'fastify';
import type { WebSocket } from '@fastify/websocket';
import { randomUUID } from 'node:crypto';
import type {
  ClientMessage,
  ServerMessage,
  ServerDeliver,
} from '@slovo/protocol';
import {
  registerConnection,
  removeConnection,
  getConnection,
  isOnline,
} from './connections.js';
import { setOnline, setOffline, refreshPresence } from './presence.js';
import { pushToUser } from '../services/push.js';

const PING_INTERVAL_MS = 30_000;
const MSG_MAX_BYTES = 64 * 1024; // 64 KB ciphertext max

export async function handleConnection(
  ws: WebSocket,
  userId: string,
  fastify: FastifyInstance,
): Promise<void> {
  const { db, redis, log } = fastify;

  // Register and mark online
  registerConnection(userId, ws);
  await setOnline(redis, userId);

  // Broadcast presence to interested parties (Phase 1: best-effort)
  broadcastPresence(userId, true);

  // Flush queued messages
  await flushQueue(ws, userId, db);

  // Keepalive ping
  const pingTimer = setInterval(() => {
    if (ws.readyState === ws.OPEN) {
      send(ws, { type: 'pong' }); // server-initiated keepalive
      refreshPresence(redis, userId).catch(() => {});
    }
  }, PING_INTERVAL_MS);

  ws.on('message', async (raw: Buffer | ArrayBuffer | Buffer[]) => {
    if (raw.toString().length > MSG_MAX_BYTES) {
      send(ws, { type: 'error', code: 'MESSAGE_TOO_LARGE', message: 'Max 64 KB' });
      return;
    }

    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientMessage;
    } catch {
      return;
    }

    try {
      await dispatch(msg, userId, ws, fastify);
    } catch (err) {
      log.error({ err, userId }, 'WebSocket dispatch error');
    }
  });

  ws.on('close', async () => {
    clearInterval(pingTimer);
    removeConnection(userId);
    await setOffline(redis, userId);
    broadcastPresence(userId, false);
  });

  ws.on('error', (err: Error) => {
    log.warn({ err, userId }, 'WebSocket error');
  });
}

async function dispatch(
  msg: ClientMessage,
  userId: string,
  ws: WebSocket,
  fastify: FastifyInstance,
): Promise<void> {
  const { db } = fastify;

  switch (msg.type) {
    case 'ping':
      send(ws, { type: 'pong' });
      break;

    case 'send': {
      const { msgId, to, conversationId, ciphertext, mediaRef, expiresIn, senderKeyIndex } = msg;

      const now = new Date();
      const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000) : null;

      // For direct chats, verify recipient exists
      if (to) {
        const recipient = await db
          .selectFrom('users').select('id')
          .where('id', '=', to).where('deleted_at', 'is', null)
          .executeTakeFirst();

        if (!recipient) {
          send(ws, { type: 'error', code: 'USER_NOT_FOUND', message: 'Recipient not found', relatedMsgId: msgId });
          return;
        }
      }

      // Store in DB
      await db.insertInto('messages').values({
        id: msgId,
        conversation_id: conversationId,
        sender_id: userId,
        ciphertext,
        media_ref: mediaRef ?? null,
        timestamp: now,
        expires_at: expiresAt,
        edited_at: null,
        deleted_for_everyone_at: null,
      }).execute();

      // Ack to sender
      send(ws, { type: 'delivered', msgId, timestamp: now.getTime() });

      // Relay to recipients: direct → one, group → all members except sender
      const recipientIds = to
        ? [to]
        : (await db
            .selectFrom('conversation_members')
            .select('user_id')
            .where('conversation_id', '=', conversationId)
            .where('user_id', '!=', userId)
            .where('left_at', 'is', null)
            .execute()
          ).map((m) => m.user_id);

      const deliver: ServerDeliver = {
        type: 'deliver',
        msgId,
        from: userId,
        conversationId,
        ciphertext,
        ...(mediaRef != null && { mediaRef }),
        timestamp: now.getTime(),
        ...(expiresIn !== undefined && { expiresIn }),
        ...(senderKeyIndex !== undefined && { senderKeyIndex }),
      };

      // Get sender's display name for push notification title
      const sender = await db
        .selectFrom('users').select('display_name')
        .where('id', '=', userId).executeTakeFirst();
      const senderName = sender?.display_name ?? 'Новое сообщение';

      for (const rid of recipientIds) {
        const rws = getConnection(rid);
        if (rws?.readyState === rws?.OPEN) {
          send(rws, deliver);
        } else {
          // Recipient is offline — send push notification
          pushToUser(db, rid, {
            title: senderName,
            body: 'Новое зашифрованное сообщение',
            data: { conversationId, msgId, type: 'message' },
          }).catch(() => {});
        }
      }
      break;
    }

    case 'skd': {
      // Relay Sender Key Distribution to the target recipient
      const { conversationId, to, ciphertext } = msg;
      const recipientWs = getConnection(to);
      if (recipientWs?.readyState === recipientWs?.OPEN) {
        send(recipientWs, { type: 'skd', conversationId, from: userId, ciphertext });
      }
      break;
    }

    case 'edit': {
      const { msgId, conversationId, to, newCiphertext } = msg;

      const existing = await db
        .selectFrom('messages')
        .select(['sender_id', 'deleted_for_everyone_at'])
        .where('id', '=', msgId)
        .where('conversation_id', '=', conversationId)
        .executeTakeFirst();

      if (!existing || existing.sender_id !== userId || existing.deleted_for_everyone_at) {
        send(ws, { type: 'error', code: 'USER_NOT_FOUND', message: 'Cannot edit this message', relatedMsgId: msgId });
        return;
      }

      const now = new Date();
      await db.updateTable('messages')
        .set({ ciphertext: newCiphertext, edited_at: now })
        .where('id', '=', msgId)
        .execute();

      const recipientWs = getConnection(to);
      if (recipientWs?.readyState === recipientWs?.OPEN) {
        send(recipientWs, { type: 'edited', msgId, newCiphertext, editedAt: now.getTime() });
      }
      send(ws, { type: 'edited', msgId, newCiphertext, editedAt: now.getTime() });
      break;
    }

    case 'delete': {
      const { msgId, conversationId, to } = msg;

      const existing = await db
        .selectFrom('messages')
        .select(['sender_id', 'deleted_for_everyone_at'])
        .where('id', '=', msgId)
        .where('conversation_id', '=', conversationId)
        .executeTakeFirst();

      if (!existing || existing.sender_id !== userId || existing.deleted_for_everyone_at) {
        send(ws, { type: 'error', code: 'USER_NOT_FOUND', message: 'Cannot delete this message', relatedMsgId: msgId });
        return;
      }

      await db.updateTable('messages')
        .set({ deleted_for_everyone_at: new Date() })
        .where('id', '=', msgId)
        .execute();

      const recipientWs = getConnection(to);
      if (recipientWs?.readyState === recipientWs?.OPEN) {
        send(recipientWs, { type: 'deleted', msgId });
      }
      send(ws, { type: 'deleted', msgId });
      break;
    }

    case 'ack': {
      // Mark message as delivered (no-op in Phase 1 — read receipts are client-side)
      break;
    }

    case 'typing': {
      const { conversationId, state } = msg;

      // Find the other participant(s) in this conversation and forward typing indicator
      const members = await db
        .selectFrom('conversation_members')
        .select('user_id')
        .where('conversation_id', '=', conversationId)
        .where('user_id', '!=', userId)
        .where('left_at', 'is', null)
        .execute();

      for (const { user_id } of members) {
        const memberWs = getConnection(user_id);
        if (memberWs?.readyState === memberWs?.OPEN) {
          send(memberWs, { type: 'typing', conversationId, userId, state });
        }
      }
      break;
    }

    case 'presence_subscribe': {
      const { userIds } = msg;
      const online = await fastify.redis.mGet(userIds.map((id) => `presence:${id}`));
      for (const [i, uid] of userIds.entries()) {
        send(ws, {
          type: 'presence',
          userId: uid,
          status: online[i] === '1' ? 'online' : 'offline',
        });
      }
      break;
    }

    // ── WebRTC signaling relay ────────────────────────────────────────────────

    case 'callOffer': {
      const { to, conversationId, sdp, peerName } = msg;
      const rws = getConnection(to);
      if (rws?.readyState === rws?.OPEN) {
        send(rws, { type: 'callOffer', from: userId, conversationId, sdp, peerName });
      }
      break;
    }

    case 'callAnswer': {
      const { to, conversationId, sdp } = msg;
      const rws = getConnection(to);
      if (rws?.readyState === rws?.OPEN) {
        send(rws, { type: 'callAnswer', from: userId, conversationId, sdp });
      }
      break;
    }

    case 'callIce': {
      const { to, conversationId, candidate } = msg;
      const rws = getConnection(to);
      if (rws?.readyState === rws?.OPEN) {
        send(rws, { type: 'callIce', from: userId, conversationId, candidate });
      }
      break;
    }

    case 'callEnd': {
      const { to, conversationId } = msg;
      const rws = getConnection(to);
      if (rws?.readyState === rws?.OPEN) {
        send(rws, { type: 'callEnd', from: userId, conversationId });
      }
      break;
    }
  }
}

// Deliver all queued messages for this user (sent while offline)
async function flushQueue(
  ws: WebSocket,
  userId: string,
  db: FastifyInstance['db'],
): Promise<void> {
  // Find all conversations this user is in
  const memberships = await db
    .selectFrom('conversation_members')
    .select('conversation_id')
    .where('user_id', '=', userId)
    .where('left_at', 'is', null)
    .execute();

  if (memberships.length === 0) return;

  const conversationIds = memberships.map((m) => m.conversation_id);

  // Get messages sent to these conversations after last ack
  // Phase 1: deliver all undeleted messages from last 30 days not sent by self
  const pending = await db
    .selectFrom('messages')
    .selectAll()
    .where('conversation_id', 'in', conversationIds)
    .where('sender_id', '!=', userId)
    .where('deleted_for_everyone_at', 'is', null)
    .where('timestamp', '>', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000))
    .orderBy('timestamp', 'asc')
    .limit(500)
    .execute();

  for (const msg of pending) {
    if (ws.readyState !== ws.OPEN) break;
    send(ws, {
      type: 'deliver',
      msgId: msg.id,
      from: msg.sender_id,
      conversationId: msg.conversation_id,
      ciphertext: msg.ciphertext,
      ...(msg.media_ref != null && { mediaRef: msg.media_ref }),
      timestamp: msg.timestamp.getTime(),
      expiresIn: msg.expires_at
        ? Math.max(0, Math.floor((msg.expires_at.getTime() - Date.now()) / 1000))
        : null,
    });
  }
}

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastPresence(userId: string, online: boolean): void {
  // In Phase 1 with single process, broadcast to everyone who has this user's socket open
  // More sophisticated in multi-node (Redis Pub/Sub)
  // No-op placeholder — clients poll via presence_subscribe
}
