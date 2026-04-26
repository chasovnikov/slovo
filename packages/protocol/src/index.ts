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
  | ClientSKD
  | ClientPresenceSubscribe
  | ClientPing
  | ClientCallOffer
  | ClientCallAnswer
  | ClientCallIce
  | ClientCallEnd;

export type ServerMessage =
  | ServerDeliver
  | ServerDelivered
  | ServerEdited
  | ServerDeleted
  | ServerSKD
  | ServerTyping
  | ServerPresence
  | ServerPong
  | ServerError
  | ServerCallOffer
  | ServerCallAnswer
  | ServerCallIce
  | ServerCallEnd;

// Client → Server

export interface ClientSend {
  type: 'send';
  msgId: MessageId;
  /** Direct chat: recipient user ID. Group chat: omit — server relays to all members. */
  to?: UserId;
  conversationId: ConversationId;
  ciphertext: string;
  mediaRef?: string;
  expiresIn?: number | null;
  /** Group Sender Key index — present for group messages */
  senderKeyIndex?: number;
}

/** Sender Key Distribution — sent individually to each group member */
export interface ClientSKD {
  type: 'skd';
  conversationId: ConversationId;
  to: UserId; // one recipient
  /** Signal-encrypted blob containing the Sender Key state */
  ciphertext: string;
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

// ─── WebRTC signaling (client → server) ──────────────────────────────────────

export interface ClientCallOffer {
  type: 'callOffer';
  to: UserId;
  conversationId: ConversationId;
  sdp: string;
  peerName: string; // caller's display name, relayed to callee
}

export interface ClientCallAnswer {
  type: 'callAnswer';
  to: UserId;
  conversationId: ConversationId;
  sdp: string;
}

export interface ClientCallIce {
  type: 'callIce';
  to: UserId;
  conversationId: ConversationId;
  candidate: string; // JSON-serialised RTCIceCandidate
}

export interface ClientCallEnd {
  type: 'callEnd';
  to: UserId;
  conversationId: ConversationId;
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

/** Relayed Sender Key Distribution — received from a group member */
export interface ServerSKD {
  type: 'skd';
  conversationId: ConversationId;
  from: UserId;
  ciphertext: string;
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

// ─── WebRTC signaling (server → client) ──────────────────────────────────────

export interface ServerCallOffer {
  type: 'callOffer';
  from: UserId;
  conversationId: ConversationId;
  sdp: string;
  peerName: string;
}

export interface ServerCallAnswer {
  type: 'callAnswer';
  from: UserId;
  conversationId: ConversationId;
  sdp: string;
}

export interface ServerCallIce {
  type: 'callIce';
  from: UserId;
  conversationId: ConversationId;
  candidate: string;
}

export interface ServerCallEnd {
  type: 'callEnd';
  from: UserId;
  conversationId: ConversationId;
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
