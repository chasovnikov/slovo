/**
 * @slovo/crypto — Signal Protocol key generation and safety numbers.
 *
 * This package runs in Node.js (server, tests) using @signalapp/libsignal-client.
 * The mobile app has its own tweetnacl-based implementation in services/signal.ts.
 *
 * All key material returned here is plain Uint8Array — no libsignal objects leak out.
 */
import {
  IdentityKeyPair,
  PrivateKey,
  PublicKey,
  Fingerprint,
} from '@signalapp/libsignal-client';
export type { SignalPreKeyBundle } from '@slovo/protocol';

// ─── Key types ────────────────────────────────────────────────────────────────

export interface IdentityKeyPairBytes {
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
  identityKeyPair: IdentityKeyPairBytes;
  registrationId: number;
  signedPreKey: SignedPreKey;
  oneTimePreKeys: OneTimePreKey[];
}

// ─── Media encryption types ───────────────────────────────────────────────────

export interface EncryptedMedia {
  ciphertext: Uint8Array;
  key: Uint8Array;
  iv: Uint8Array;
}

// ─── Key generation ───────────────────────────────────────────────────────────

/**
 * Generate a full Signal key set for a new device registration.
 * Call once per device. Store private keys securely; upload only public parts.
 */
export function generateRegistrationKeys(oneTimePreKeyCount = 100): GeneratedKeys {
  const identityKP = IdentityKeyPair.generate();

  const registrationId = (Math.floor(Math.random() * 16380) + 1);

  // Signed prekey: fresh X25519 key signed with identity key
  const spkPriv = PrivateKey.generate();
  const spkPub = spkPriv.getPublicKey();
  const spkSig = identityKP.privateKey.sign(spkPub.serialize());

  const signedPreKey: SignedPreKey = {
    keyId: 1,
    publicKey: new Uint8Array(spkPub.serialize()),
    privateKey: new Uint8Array(spkPriv.serialize()),
    signature: new Uint8Array(spkSig),
  };

  const oneTimePreKeys: OneTimePreKey[] = [];
  for (let i = 1; i <= oneTimePreKeyCount; i++) {
    const priv = PrivateKey.generate();
    const pub = priv.getPublicKey();
    oneTimePreKeys.push({
      keyId: i,
      publicKey: new Uint8Array(pub.serialize()),
      privateKey: new Uint8Array(priv.serialize()),
    });
  }

  return {
    identityKeyPair: {
      publicKey: new Uint8Array(identityKP.publicKey.serialize()),
      privateKey: new Uint8Array(identityKP.privateKey.serialize()),
    },
    registrationId,
    signedPreKey,
    oneTimePreKeys,
  };
}

// ─── Media encryption (AES-256-GCM via WebCrypto) ────────────────────────────

export async function encryptMedia(plaintext: Uint8Array): Promise<EncryptedMedia> {
  const key = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));

  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw', key, { name: 'AES-GCM' }, false, ['encrypt'],
  );
  const buf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, plaintext);

  return { ciphertext: new Uint8Array(buf), key, iv };
}

export async function decryptMedia(
  ciphertext: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
): Promise<Uint8Array> {
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw', key, { name: 'AES-GCM' }, false, ['decrypt'],
  );
  const buf = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cryptoKey, ciphertext);
  return new Uint8Array(buf);
}

// ─── Safety numbers ───────────────────────────────────────────────────────────

/**
 * Compute a Signal-compatible 60-digit safety number string.
 * Both parties must provide their own identity public key bytes and a stable user ID.
 */
export function formatSafetyNumbers(
  localIdentityBytes: Uint8Array,
  remoteIdentityBytes: Uint8Array,
  localUserId: string,
  remoteUserId: string,
): string {
  const localKey = PublicKey.deserialize(Buffer.from(localIdentityBytes));
  const remoteKey = PublicKey.deserialize(Buffer.from(remoteIdentityBytes));

  const fp = Fingerprint.new(
    5200,
    2,
    Buffer.from(localUserId),
    localKey,
    Buffer.from(remoteUserId),
    remoteKey,
  );
  return fp.displayableFingerprint().toString();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

export function fromBase64(str: string): Uint8Array {
  return new Uint8Array(Buffer.from(str, 'base64'));
}
