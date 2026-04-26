// Wire format types shared between server and mobile clients

export type UserId = string; // UUID v4
export type MessageId = string; // UUID v4
export type ConversationId = string; // UUID v4
export type Timestamp = number; // Unix ms

// ─── WebSocket message types ──────────────────────────────────────────────────

export type ClientMessage =
  | ClientSend
  | ClientEdit
  | ClientDelete
  | ClientAck
  | ClientTyping
  | ClientPresenceSubscribe
  | ClientPing;

export type ServerMessage =
  | ServerDeliver
  | ServerDelivered
  | ServerEdited
  | ServerDeleted
  | ServerTyping
  | ServerPresence
  | ServerPong
  | ServerError;

// Client → Server

export interface ClientSend {
  type: 'send';
  msgId: MessageId; // client-generated, for dedup
  to: UserId;
  conversationId: ConversationId;
  ciphertext: string; // base64-encoded Signal envelope
  mediaRef?: string; // S3 object key for encrypted media
  expiresIn?: number | null; // seconds until disappear, null = off
}

export interface ClientAck {
  type: 'ack';
  msgId: MessageId;
}

export interface ClientTyping {
  type: 'typing';
  conversationId: ConversationId;
  state: 'start' | 'stop';
}

export interface ClientPresenceSubscribe {
  type: 'presence_subscribe';
  userIds: UserId[];
}

export interface ClientEdit {
  type: 'edit';
  msgId: MessageId;
  conversationId: ConversationId;
  to: UserId;
  newCiphertext: string;
}

export interface ClientDelete {
  type: 'delete';
  msgId: MessageId;
  conversationId: ConversationId;
  to: UserId;
}

export interface ClientPing {
  type: 'ping';
}

// Server → Client

export interface ServerDeliver {
  type: 'deliver';
  msgId: MessageId;
  from: UserId;
  conversationId: ConversationId;
  ciphertext: string;
  mediaRef?: string;
  timestamp: Timestamp;
  expiresIn?: number | null;
}

export interface ServerDelivered {
  type: 'delivered';
  msgId: MessageId;
  timestamp: Timestamp;
}

export interface ServerEdited {
  type: 'edited';
  msgId: MessageId;
  newCiphertext: string;
  editedAt: Timestamp;
}

export interface ServerDeleted {
  type: 'deleted';
  msgId: MessageId;
}

export interface ServerTyping {
  type: 'typing';
  conversationId: ConversationId;
  userId: UserId;
  state: 'start' | 'stop';
}

export interface ServerPresence {
  type: 'presence';
  userId: UserId;
  status: 'online' | 'offline';
  lastSeenAt?: Timestamp; // only when status=offline
}

export interface ServerPong {
  type: 'pong';
}

export interface ServerError {
  type: 'error';
  code: ErrorCode;
  message: string;
  relatedMsgId?: MessageId;
}

export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'USER_NOT_FOUND'
  | 'PREKEYS_EXHAUSTED'
  | 'MESSAGE_TOO_LARGE'
  | 'INTERNAL';

// ─── REST API types ───────────────────────────────────────────────────────────

export interface SignalPreKeyBundle {
  identityKey: string; // base64
  signedPreKey: {
    keyId: number;
    publicKey: string; // base64
    signature: string; // base64
  };
  oneTimePreKey?: {
    keyId: number;
    publicKey: string; // base64
  };
}

export interface UserPublicProfile {
  id: UserId;
  username?: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
}

export interface ConversationMeta {
  id: ConversationId;
  type: 'direct' | 'group';
  participants: UserId[];
  createdAt: Timestamp;
  disappearingTimer?: number | null;
}

// ─── Reaction types ───────────────────────────────────────────────────────────

export type ReactionEmoji = '❤️' | '👍' | '👎' | '😂' | '🔥' | '😢' | '🙏' | '👀';

export const ALLOWED_REACTIONS: ReactionEmoji[] = [
  '❤️', '👍', '👎', '😂', '🔥', '😢', '🙏', '👀',
];

export interface Reaction {
  emoji: ReactionEmoji;
  userId: UserId;
  msgId: MessageId;
  timestamp: Timestamp;
}
