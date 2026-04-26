-- Migration 001: Initial schema

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- Users
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash TEXT NOT NULL UNIQUE,
  username CITEXT UNIQUE CHECK (username ~ '^[a-zA-Z0-9_]{3,32}$'),
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 64),
  avatar_url TEXT,
  bio TEXT CHECK (char_length(bio) <= 70),
  registration_id INTEGER NOT NULL,
  privacy_last_seen TEXT NOT NULL DEFAULT 'contacts' CHECK (privacy_last_seen IN ('everyone','contacts','nobody')),
  privacy_online TEXT NOT NULL DEFAULT 'contacts' CHECK (privacy_online IN ('everyone','contacts','nobody')),
  privacy_avatar TEXT NOT NULL DEFAULT 'contacts' CHECK (privacy_avatar IN ('everyone','contacts','nobody')),
  privacy_search_by_username BOOLEAN NOT NULL DEFAULT FALSE,
  cloud_password_hash TEXT,
  cloud_password_hint TEXT CHECK (char_length(cloud_password_hint) <= 128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX users_phone_hash_idx ON users (phone_hash);
CREATE INDEX users_username_idx ON users (username) WHERE username IS NOT NULL;

-- Phone verifications (OTP)
CREATE TABLE phone_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX phone_verifications_phone_hash_idx ON phone_verifications (phone_hash);

-- Refresh tokens
CREATE TABLE refresh_tokens (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens (user_id);

-- Signal identity keys
CREATE TABLE signal_identity_keys (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id INTEGER NOT NULL DEFAULT 1,
  identity_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, device_id)
);

-- Signal signed prekeys
CREATE TABLE signal_signed_prekeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id INTEGER NOT NULL DEFAULT 1,
  key_id INTEGER NOT NULL,
  public_key TEXT NOT NULL,
  signature TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, device_id, key_id)
);

-- Signal one-time prekeys
CREATE TABLE signal_one_time_prekeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id INTEGER NOT NULL DEFAULT 1,
  key_id INTEGER NOT NULL,
  public_key TEXT NOT NULL,
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, device_id, key_id)
);

CREATE INDEX signal_one_time_prekeys_unclaimed_idx
  ON signal_one_time_prekeys (user_id, device_id)
  WHERE claimed_at IS NULL;

-- Conversations
CREATE TABLE conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('direct','group')),
  name TEXT CHECK (char_length(name) <= 64),
  avatar_url TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  disappearing_timer INTEGER -- seconds, NULL = off
);

-- Conversation members
CREATE TABLE conversation_members (
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX conversation_members_user_idx ON conversation_members (user_id) WHERE left_at IS NULL;

-- Messages (encrypted, server never sees plaintext)
CREATE TABLE messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id),
  ciphertext TEXT NOT NULL,
  media_ref TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  edited_at TIMESTAMPTZ,
  deleted_for_everyone_at TIMESTAMPTZ
);

CREATE INDEX messages_conversation_timestamp_idx ON messages (conversation_id, timestamp DESC);

-- Cleanup job: delete expired messages
-- (implement as a pg_cron job or background worker in production)

-- Reactions
CREATE TABLE reactions (
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (emoji IN ('❤️','👍','👎','😂','🔥','😢','🙏','👀')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

-- Blocked users
CREATE TABLE blocked_users (
  blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id)
);
