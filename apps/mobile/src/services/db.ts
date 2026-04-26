/**
 * Local SQLite database.
 *
 * Stores conversations, messages, and local key material.
 * Encryption: expo-sqlite uses SQLCipher in bare workflow (Step 4 concern).
 * In managed workflow (current), DB is unencrypted — acceptable for skeleton.
 * TODO (Step 4): migrate to bare workflow + SQLCipher key from expo-secure-store.
 */
import * as SQLite from 'expo-sqlite';

let _db: SQLite.SQLiteDatabase | null = null;

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (_db) return _db;
  _db = await SQLite.openDatabaseAsync('slovo.db');
  await migrate(_db);
  return _db;
}

async function migrate(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`PRAGMA journal_mode = WAL;`);

  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS schema_version (
      version INTEGER PRIMARY KEY
    );

    INSERT OR IGNORE INTO schema_version (version) VALUES (0);
  `);

  const row = await db.getFirstAsync<{ version: number }>('SELECT version FROM schema_version');
  const current = row?.version ?? 0;

  if (current < 1) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS conversations (
        id          TEXT PRIMARY KEY,
        type        TEXT NOT NULL CHECK (type IN ('direct','group')),
        name        TEXT,
        avatar_url  TEXT,
        last_message_text    TEXT,
        last_message_time    INTEGER,
        unread_count         INTEGER NOT NULL DEFAULT 0,
        disappearing_timer   INTEGER,
        updated_at  INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS messages (
        id                TEXT PRIMARY KEY,
        conversation_id   TEXT NOT NULL REFERENCES conversations(id),
        sender_id         TEXT NOT NULL,
        plaintext         TEXT,          -- decrypted content, NULL until decrypted
        ciphertext        TEXT NOT NULL, -- raw Signal envelope (base64)
        media_ref         TEXT,
        timestamp         INTEGER NOT NULL,
        expires_at        INTEGER,
        edited_at         INTEGER,
        deleted_locally   INTEGER NOT NULL DEFAULT 0,
        status            TEXT NOT NULL DEFAULT 'sent'
          CHECK (status IN ('sending','sent','delivered','read','failed'))
      );

      CREATE INDEX IF NOT EXISTS messages_conv_time ON messages (conversation_id, timestamp DESC);

      CREATE TABLE IF NOT EXISTS conversation_members (
        conversation_id TEXT NOT NULL,
        user_id         TEXT NOT NULL,
        display_name    TEXT NOT NULL,
        avatar_url      TEXT,
        PRIMARY KEY (conversation_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS reactions (
        message_id  TEXT NOT NULL,
        user_id     TEXT NOT NULL,
        emoji       TEXT NOT NULL,
        created_at  INTEGER NOT NULL,
        PRIMARY KEY (message_id, user_id)
      );

      -- Local Signal session state (opaque blobs from libsignal)
      CREATE TABLE IF NOT EXISTS signal_sessions (
        user_id     TEXT NOT NULL,
        device_id   INTEGER NOT NULL DEFAULT 1,
        session     BLOB NOT NULL,  -- serialized SignalProtocolAddress session
        PRIMARY KEY (user_id, device_id)
      );

      -- Pending outgoing messages (waiting for WS delivery)
      CREATE TABLE IF NOT EXISTS outbox (
        id              TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        to_user_id      TEXT NOT NULL,
        ciphertext      TEXT NOT NULL,
        media_ref       TEXT,
        created_at      INTEGER NOT NULL,
        retry_count     INTEGER NOT NULL DEFAULT 0
      );

      UPDATE schema_version SET version = 1;
    `);
  }

  if (current < 2) {
    await db.execAsync(`
      ALTER TABLE messages ADD COLUMN reply_to_id TEXT;
      ALTER TABLE messages ADD COLUMN reply_preview TEXT;
      UPDATE schema_version SET version = 2;
    `);
  }

  if (current < 3) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS sender_keys (
        group_id    TEXT NOT NULL,
        user_id     TEXT NOT NULL,
        chain_key   TEXT NOT NULL,
        chain_index INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (group_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS group_members (
        group_id     TEXT NOT NULL,
        user_id      TEXT NOT NULL,
        display_name TEXT NOT NULL,
        avatar_url   TEXT,
        PRIMARY KEY (group_id, user_id)
      );

      UPDATE schema_version SET version = 3;
    `);
  }
}

// ─── Conversation helpers ─────────────────────────────────────────────────────

export interface LocalConversation {
  id: string;
  type: 'direct' | 'group';
  name: string | null;
  avatarUrl: string | null;
  lastMessageText: string | null;
  lastMessageTime: number | null;
  unreadCount: number;
  updatedAt: number;
}

export async function getConversations(): Promise<LocalConversation[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: string; type: string; name: string | null; avatar_url: string | null;
    last_message_text: string | null; last_message_time: number | null;
    unread_count: number; updated_at: number;
  }>('SELECT * FROM conversations ORDER BY updated_at DESC');

  return rows.map((r) => ({
    id: r.id,
    type: r.type as 'direct' | 'group',
    name: r.name,
    avatarUrl: r.avatar_url,
    lastMessageText: r.last_message_text,
    lastMessageTime: r.last_message_time,
    unreadCount: r.unread_count,
    updatedAt: r.updated_at,
  }));
}

export async function upsertConversation(conv: LocalConversation): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO conversations (id, type, name, avatar_url, last_message_text, last_message_time, unread_count, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       avatar_url = excluded.avatar_url,
       last_message_text = excluded.last_message_text,
       last_message_time = excluded.last_message_time,
       unread_count = excluded.unread_count,
       updated_at = excluded.updated_at`,
    [conv.id, conv.type, conv.name, conv.avatarUrl, conv.lastMessageText,
     conv.lastMessageTime, conv.unreadCount, conv.updatedAt],
  );
}

// ─── Message helpers ──────────────────────────────────────────────────────────

export interface LocalMessage {
  id: string;
  conversationId: string;
  senderId: string;
  plaintext: string | null;
  ciphertext: string;
  mediaRef: string | null;
  timestamp: number;
  expiresAt: number | null;
  editedAt: number | null;
  deletedLocally: boolean;
  status: 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  replyToId: string | null;
  replyPreview: string | null;
}

export async function getMessages(
  conversationId: string,
  limit = 50,
  before?: number,
): Promise<LocalMessage[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM messages
     WHERE conversation_id = ? AND deleted_locally = 0
       ${before ? 'AND timestamp < ?' : ''}
     ORDER BY timestamp DESC LIMIT ?`,
    before ? [conversationId, before, limit] : [conversationId, limit],
  );
  return rows.map(rowToMessage);
}

export async function insertMessage(msg: LocalMessage): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO messages
       (id, conversation_id, sender_id, plaintext, ciphertext, media_ref,
        timestamp, expires_at, edited_at, deleted_locally, status, reply_to_id, reply_preview)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [msg.id, msg.conversationId, msg.senderId, msg.plaintext, msg.ciphertext,
     msg.mediaRef, msg.timestamp, msg.expiresAt, msg.editedAt,
     msg.deletedLocally ? 1 : 0, msg.status, msg.replyToId, msg.replyPreview],
  );
}

export async function updateMessagePlaintext(
  id: string,
  plaintext: string,
  editedAt?: number,
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE messages SET plaintext = ?, edited_at = COALESCE(?, edited_at) WHERE id = ?`,
    [plaintext, editedAt ?? null, id],
  );
}

export async function updateMessageStatus(id: string, status: LocalMessage['status']): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE messages SET status = ? WHERE id = ?', [status, id]);
}

export async function deleteMessageLocally(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE messages SET deleted_locally = 1, plaintext = NULL WHERE id = ?', [id]);
}

export async function updateConversationTimer(
  id: string,
  disappearingTimer: number | null,
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE conversations SET disappearing_timer = ? WHERE id = ?',
    [disappearingTimer, id],
  );
}

// ─── Sender key helpers ───────────────────────────────────────────────────────

export interface SenderKeyRow {
  groupId: string;
  userId: string;
  chainKey: string;   // base64
  chainIndex: number;
}

export async function getSenderKey(groupId: string, userId: string): Promise<SenderKeyRow | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ chain_key: string; chain_index: number }>(
    'SELECT chain_key, chain_index FROM sender_keys WHERE group_id = ? AND user_id = ?',
    [groupId, userId],
  );
  if (!row) return null;
  return { groupId, userId, chainKey: row.chain_key, chainIndex: row.chain_index };
}

export async function saveSenderKey(key: SenderKeyRow): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sender_keys (group_id, user_id, chain_key, chain_index)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (group_id, user_id) DO UPDATE SET chain_key = excluded.chain_key, chain_index = excluded.chain_index`,
    [key.groupId, key.userId, key.chainKey, key.chainIndex],
  );
}

export async function deleteSenderKey(groupId: string, userId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM sender_keys WHERE group_id = ? AND user_id = ?', [groupId, userId]);
}

// ─── Group member cache ───────────────────────────────────────────────────────

export interface GroupMember {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
}

export async function saveGroupMembers(groupId: string, members: GroupMember[]): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM group_members WHERE group_id = ?', [groupId]);
  for (const m of members) {
    await db.runAsync(
      'INSERT OR REPLACE INTO group_members (group_id, user_id, display_name, avatar_url) VALUES (?, ?, ?, ?)',
      [groupId, m.userId, m.displayName, m.avatarUrl],
    );
  }
}

export async function getGroupMembers(groupId: string): Promise<GroupMember[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ user_id: string; display_name: string; avatar_url: string | null }>(
    'SELECT user_id, display_name, avatar_url FROM group_members WHERE group_id = ?',
    [groupId],
  );
  return rows.map((r) => ({ userId: r.user_id, displayName: r.display_name, avatarUrl: r.avatar_url }));
}

function rowToMessage(r: Record<string, unknown>): LocalMessage {
  return {
    id: r['id'] as string,
    conversationId: r['conversation_id'] as string,
    senderId: r['sender_id'] as string,
    plaintext: r['plaintext'] as string | null,
    ciphertext: r['ciphertext'] as string,
    mediaRef: r['media_ref'] as string | null,
    timestamp: r['timestamp'] as number,
    expiresAt: r['expires_at'] as number | null,
    editedAt: r['edited_at'] as number | null,
    deletedLocally: (r['deleted_locally'] as number) === 1,
    status: r['status'] as LocalMessage['status'],
    replyToId: (r['reply_to_id'] as string | null) ?? null,
    replyPreview: (r['reply_preview'] as string | null) ?? null,
  };
}
