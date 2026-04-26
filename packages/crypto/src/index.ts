/**
 * @slovo/crypto — Signal Protocol wrappers
 *
 * This package wraps @signalapp/libsignal-client to provide a clean
 * typed API for key generation, session management, and message
 * encryption/decryption.
 *
 * All crypto MUST go through these wrappers — never import libsignal directly
 * from app code. This ensures we have one place to audit and test.
 */

// Re-export types needed by consumers
export type { SignalPreKeyBundle } from '@slovo/protocol';

// ─── Key types ────────────────────────────────────────────────────────────────

export interface IdentityKeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

export interface SignedPreKey {
  keyId: number;
  publicKey: Uint8Array;
  privateKey: Uint8Array;
  signature: Uint8Array;
}

export interface OneTimePreKey {
  keyId: number;
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

export interface GeneratedKeys {
  identityKeyPair: IdentityKeyPair;
  registrationId: number;
  signedPreKey: SignedPreKey;
  oneTimePreKeys: OneTimePreKey[];
}

// ─── Media encryption types ───────────────────────────────────────────────────

export interface EncryptedMedia {
  ciphertext: Uint8Array;
  key: Uint8Array; // 32 bytes, AES-256 key
  iv: Uint8Array; // 12 bytes, GCM nonce
}

// ─── Key generation ───────────────────────────────────────────────────────────

/**
 * Generate a full set of Signal keys for a new device registration.
 * Call once per device — store securely (Keychain/Keystore).
 * Upload public keys to server. Keep private keys LOCAL ONLY.
 */
export async function generateRegistrationKeys(
  oneTimePreKeyCount = 100,
): Promise<GeneratedKeys> {
  // TODO (Step 4): implement using @signalapp/libsignal-client
  // Placeholder shape — do not use in production
  throw new Error('generateRegistrationKeys: not implemented yet (Step 4)');
}

// ─── Media encryption ─────────────────────────────────────────────────────────

/**
 * Encrypt a media file client-side before uploading to S3.
 * The returned key+iv are sent to the recipient via a Signal message.
 */
export async function encryptMedia(plaintext: Uint8Array): Promise<EncryptedMedia> {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    key,
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );

  const ciphertextBuffer = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    plaintext,
  );

  return {
    ciphertext: new Uint8Array(ciphertextBuffer),
    key,
    iv,
  };
}

/**
 * Decrypt a media blob downloaded from S3.
 * key and iv come from the decrypted Signal message.
 */
export async function decryptMedia(
  ciphertext: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
): Promise<Uint8Array> {
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    key,
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  );

  const plaintext = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    ciphertext,
  );

  return new Uint8Array(plaintext);
}

// ─── Safety numbers ───────────────────────────────────────────────────────────

/**
 * Generate a human-readable safety number string for identity verification.
 * Returns 60 digits split into groups of 5, like Signal.
 */
export function formatSafetyNumbers(localIdentity: Uint8Array, remoteIdentity: Uint8Array): string {
  // TODO (Step 4): implement using libsignal FingerprintGenerator
  throw new Error('formatSafetyNumbers: not implemented yet (Step 4)');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

export function fromBase64(str: string): Uint8Array {
  return new Uint8Array(Buffer.from(str, 'base64'));
}
