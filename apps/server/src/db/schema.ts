/**
 * Kysely database schema types.
 * Mirrors the SQL migrations exactly — keep in sync.
 */

export interface Database {
  users: UsersTable;
  phone_verifications: PhoneVerificationsTable;
  refresh_tokens: RefreshTokensTable;
  signal_identity_keys: SignalIdentityKeysTable;
  signal_signed_prekeys: SignalSignedPrekeysTable;
  signal_one_time_prekeys: SignalOneTimePrekeysTable;
  conversations: ConversationsTable;
  conversation_members: ConversationMembersTable;
  messages: MessagesTable;
  reactions: ReactionsTable;
  blocked_users: BlockedUsersTable;
  device_tokens: DeviceTokensTable;
}

export interface UsersTable {
  id: string; // UUID
  phone_hash: string; // SHA-256(phone), for lookup
  username: string | null; // @username, citext, unique
  display_name: string;
  avatar_url: string | null;
  bio: string | null; // max 70 chars
  registration_id: number; // Signal registration ID
  created_at: Date;
  deleted_at: Date | null;

  // Privacy settings
  privacy_last_seen: 'everyone' | 'contacts' | 'nobody';
  privacy_online: 'everyone' | 'contacts' | 'nobody';
  privacy_avatar: 'everyone' | 'contacts' | 'nobody';
  privacy_search_by_username: boolean; // default false

  // 2FA cloud password
  cloud_password_hash: string | null;
  cloud_password_hint: string | null;
}

export interface PhoneVerificationsTable {
  id: string; // UUID
  phone_hash: string;
  code_hash: string; // bcrypt(code)
  attempts: number; // max 5
  expires_at: Date;
  created_at: Date;
}

export interface RefreshTokensTable {
  id: string; // UUID = jti
  user_id: string;
  token_hash: string; // SHA-256(token)
  device_name: string | null;
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
}

export interface SignalIdentityKeysTable {
  user_id: string;
  device_id: number; // always 1 in Phase 1 (single device)
  identity_key: string; // base64 public key
  created_at: Date;
}

export interface SignalSignedPrekeysTable {
  id: string; // UUID
  user_id: string;
  device_id: number;
  key_id: number;
  public_key: string; // base64
  signature: string; // base64
  created_at: Date;
}

export interface SignalOneTimePrekeysTable {
  id: string; // UUID
  user_id: string;
  device_id: number;
  key_id: number;
  public_key: string; // base64
  claimed_at: Date | null;
  created_at: Date;
}

export interface ConversationsTable {
  id: string; // UUID
  type: 'direct' | 'group';
  name: string | null; // only for groups
  avatar_url: string | null;
  created_by: string; // user_id
  created_at: Date;
  disappearing_timer: number | null; // seconds
}

export interface ConversationMembersTable {
  conversation_id: string;
  user_id: string;
  joined_at: Date;
  left_at: Date | null;
}

export interface MessagesTable {
  id: string; // UUID
  conversation_id: string;
  sender_id: string;
  ciphertext: string; // Signal envelope, base64
  media_ref: string | null; // S3 key
  timestamp: Date;
  expires_at: Date | null;
  edited_at: Date | null;
  deleted_for_everyone_at: Date | null;
}

export interface ReactionsTable {
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: Date;
}

export interface BlockedUsersTable {
  blocker_id: string;
  blocked_id: string;
  created_at: Date;
}

export interface DeviceTokensTable {
  user_id: string;
  token: string;
  platform: 'ios' | 'android' | 'web';
  updated_at: Date;
}
