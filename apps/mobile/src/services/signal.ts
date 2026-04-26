/**
 * Signal Protocol implementation for React Native using tweetnacl + WebCrypto.
 *
 * Architecture:
 *   - X3DH key agreement for session establishment
 *   - Symmetric-key ratchet for per-message key derivation (MVP; DH ratchet = Phase 2)
 *   - nacl.secretbox (XSalsa20-Poly1305) for message encryption
 *   - Sessions persisted in SQLite signal_sessions table
 *   - Private identity keys stored in expo-secure-store
 */
import nacl from 'tweetnacl';
import * as SecureStore from 'expo-secure-store';
import { getDb } from './db';
import type { SignalPreKeyBundle } from '@slovo/protocol';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DeviceKeys {
  /** Ed25519 identity key (used for signing + safety numbers) */
  identitySignPub: Uint8Array;   // 32 bytes
  identitySignPriv: Uint8Array;  // 64 bytes (seed + pub)
  /** X25519 identity DH key (used in X3DH) */
  identityDHPub: Uint8Array;     // 32 bytes
  identityDHPriv: Uint8Array;    // 32 bytes
  /** Current signed prekey */
  spkId: number;
  spkPub: Uint8Array;
  spkPriv: Uint8Array;
  spkSig: Uint8Array;            // Ed25519 signature of spkPub by identitySignPriv
  /** One-time prekeys (private halves, keyed by id) */
  otpPriv: Record<number, string>; // keyId → base64 private key
  registrationId: number;
}

/** Symmetric ratchet session state stored per peer */
interface SessionState {
  version: 1;
  theirIdentityDHPub: string; // base64 — for safety numbers
  sendCk: string;              // base64 sending chain key
  recvCk: string;              // base64 receiving chain key (empty until first message received)
  sendIndex: number;
  recvIndex: number;
}

// ─── HKDF / HMAC via WebCrypto ────────────────────────────────────────────────

function toBuffer(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
}

async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: string, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', toBuffer(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: toBuffer(salt), info: new TextEncoder().encode(info) },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', toBuffer(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, toBuffer(data));
  return new Uint8Array(sig);
}

/** Advance chain key → returns [new_chain_key, message_key] */
async function advanceChain(ck: Uint8Array): Promise<[Uint8Array, Uint8Array]> {
  const msgKey = await hmacSha256(ck, new Uint8Array([0x01]));
  const newCk  = await hmacSha256(ck, new Uint8Array([0x02]));
  return [newCk, msgKey];
}

// ─── Key generation ───────────────────────────────────────────────────────────

function randomId(): number {
  return Math.floor(Math.random() * 0xffffff) + 1;
}

export function generateDeviceKeys(): DeviceKeys {
  const signKP = nacl.sign.keyPair();
  const dhKP   = nacl.box.keyPair();
  const spkKP  = nacl.box.keyPair();
  const spkId  = 1;
  const spkSig = nacl.sign.detached(spkKP.publicKey, signKP.secretKey);

  return {
    identitySignPub:  signKP.publicKey,
    identitySignPriv: signKP.secretKey,
    identityDHPub:   dhKP.publicKey,
    identityDHPriv:  dhKP.secretKey,
    spkId,
    spkPub:  spkKP.publicKey,
    spkPriv: spkKP.secretKey,
    spkSig,
    otpPriv: {},
    registrationId: randomId(),
  };
}

export function generateOneTimePreKeys(count = 100): Array<{ keyId: number; pub: Uint8Array; priv: Uint8Array }> {
  return Array.from({ length: count }, (_, i) => {
    const kp = nacl.box.keyPair();
    return { keyId: i + 1, pub: kp.publicKey, priv: kp.secretKey };
  });
}

// ─── Secure storage ───────────────────────────────────────────────────────────

const DEVICE_KEYS_KEY = 'slovo.deviceKeys';

function serializeDeviceKeys(keys: DeviceKeys): string {
  return JSON.stringify({
    identitySignPub:  b64(keys.identitySignPub),
    identitySignPriv: b64(keys.identitySignPriv),
    identityDHPub:   b64(keys.identityDHPub),
    identityDHPriv:  b64(keys.identityDHPriv),
    spkId:   keys.spkId,
    spkPub:  b64(keys.spkPub),
    spkPriv: b64(keys.spkPriv),
    spkSig:  b64(keys.spkSig),
    otpPriv: keys.otpPriv,
    registrationId: keys.registrationId,
  });
}

function deserializeDeviceKeys(raw: string): DeviceKeys {
  const d = JSON.parse(raw) as Record<string, unknown>;
  return {
    identitySignPub:  fromb64(d['identitySignPub'] as string),
    identitySignPriv: fromb64(d['identitySignPriv'] as string),
    identityDHPub:   fromb64(d['identityDHPub'] as string),
    identityDHPriv:  fromb64(d['identityDHPriv'] as string),
    spkId:   d['spkId'] as number,
    spkPub:  fromb64(d['spkPub'] as string),
    spkPriv: fromb64(d['spkPriv'] as string),
    spkSig:  fromb64(d['spkSig'] as string),
    otpPriv: d['otpPriv'] as Record<number, string>,
    registrationId: d['registrationId'] as number,
  };
}

export async function loadDeviceKeys(): Promise<DeviceKeys | null> {
  const raw = await SecureStore.getItemAsync(DEVICE_KEYS_KEY);
  if (!raw) return null;
  return deserializeDeviceKeys(raw);
}

export async function saveDeviceKeys(keys: DeviceKeys): Promise<void> {
  await SecureStore.setItemAsync(DEVICE_KEYS_KEY, serializeDeviceKeys(keys));
}

// ─── X3DH session establishment ───────────────────────────────────────────────

/**
 * Initiator side (Alice sending first message to Bob).
 * Computes X3DH shared secret and returns initial session state + header bytes
 * that must be included in the first message.
 *
 * X3DH: SK = HKDF(DH1 || DH2 || DH3 [|| DH4])
 *   DH1 = DH(IK_A, SPK_B)
 *   DH2 = DH(EK_A, IK_B)
 *   DH3 = DH(EK_A, SPK_B)
 *   DH4 = DH(EK_A, OPK_B)  — if OPK available
 */
export async function initSessionAsSender(
  myKeys: DeviceKeys,
  bundle: SignalPreKeyBundle & { identityDHPub?: string },
): Promise<{ session: SessionState; ephemeralPub: Uint8Array }> {
  const theirIK  = fromb64(bundle.identityKey);
  const theirSPK = fromb64(bundle.signedPreKey.publicKey);
  const theirOPK = bundle.oneTimePreKey ? fromb64(bundle.oneTimePreKey.publicKey) : null;

  // Verify SPK signature
  const sigValid = nacl.sign.detached.verify(theirSPK, fromb64(bundle.signedPreKey.signature), theirIK);
  if (!sigValid) throw new Error('X3DH: invalid signed prekey signature');

  const ephKP = nacl.box.keyPair();

  const dh1 = nacl.scalarMult(myKeys.identityDHPriv, theirSPK);
  const dh2 = nacl.scalarMult(ephKP.secretKey, theirIK);
  const dh3 = nacl.scalarMult(ephKP.secretKey, theirSPK);

  const dhConcat = theirOPK
    ? concat(dh1, dh2, dh3, nacl.scalarMult(ephKP.secretKey, theirOPK))
    : concat(dh1, dh2, dh3);

  const F = new Uint8Array(32).fill(0xff);
  const sk = await hkdf(concat(F, dhConcat), new Uint8Array(32), 'SlovoX3DH', 64);
  const sendCk = sk.slice(0, 32);
  const recvCk = sk.slice(32, 64);

  const session: SessionState = {
    version: 1,
    theirIdentityDHPub: b64(theirIK),
    sendCk: b64(sendCk),
    recvCk: b64(recvCk),
    sendIndex: 0,
    recvIndex: 0,
  };

  return { session, ephemeralPub: ephKP.publicKey };
}

/**
 * Responder side (Bob receiving first message from Alice).
 * Called when we receive a PreKey message containing Alice's ephemeral key.
 */
export async function initSessionAsRecipient(
  myKeys: DeviceKeys,
  senderIdentityDHPub: Uint8Array,
  ephemeralPub: Uint8Array,
  usedOtpKeyId: number | null,
): Promise<SessionState> {
  const dh1 = nacl.scalarMult(myKeys.spkPriv, senderIdentityDHPub);
  const dh2 = nacl.scalarMult(myKeys.identityDHPriv, ephemeralPub);
  const dh3 = nacl.scalarMult(myKeys.spkPriv, ephemeralPub);

  let dhConcat = concat(dh1, dh2, dh3);

  if (usedOtpKeyId != null) {
    const otpPrivB64 = myKeys.otpPriv[usedOtpKeyId];
    if (otpPrivB64) {
      const otpPriv = fromb64(otpPrivB64);
      const dh4 = nacl.scalarMult(otpPriv, ephemeralPub);
      dhConcat = concat(dhConcat, dh4);
      // Remove used one-time prekey
      delete myKeys.otpPriv[usedOtpKeyId];
    }
  }

  const F = new Uint8Array(32).fill(0xff);
  const sk = await hkdf(concat(F, dhConcat), new Uint8Array(32), 'SlovoX3DH', 64);
  // Recipient's send/recv are swapped relative to sender
  const recvCk = sk.slice(0, 32);
  const sendCk = sk.slice(32, 64);

  return {
    version: 1,
    theirIdentityDHPub: b64(senderIdentityDHPub),
    sendCk: b64(sendCk),
    recvCk: b64(recvCk),
    sendIndex: 0,
    recvIndex: 0,
  };
}

// ─── Message encryption / decryption ─────────────────────────────────────────

export interface EncryptedEnvelope {
  /** base64 ciphertext (secretbox output) */
  ciphertext: string;
  /** base64 nonce (24 bytes) */
  nonce: string;
  /** present only in first message from sender (X3DH PreKey message) */
  prekey?: {
    ephemeralPub: string;        // base64
    senderIdentityDHPub: string; // base64
    spkId: number;
    otpKeyId: number | null;
  };
}

export async function encryptMessage(
  plaintext: string,
  session: SessionState,
  myKeys: DeviceKeys,
  isFirstMessage = false,
  ephemeralPub?: Uint8Array,
): Promise<{ envelope: EncryptedEnvelope; updatedSession: SessionState }> {
  const ck = fromb64(session.sendCk);
  const [newCk, msgKey] = await advanceChain(ck);

  const nonce = nacl.randomBytes(24);
  const msgBytes = new TextEncoder().encode(plaintext);
  const ciphertext = nacl.secretbox(msgBytes, nonce, msgKey);

  const updatedSession: SessionState = {
    ...session,
    sendCk: b64(newCk),
    sendIndex: session.sendIndex + 1,
  };

  const envelope: EncryptedEnvelope = {
    ciphertext: b64(ciphertext),
    nonce: b64(nonce),
  };

  if (isFirstMessage && ephemeralPub) {
    envelope.prekey = {
      ephemeralPub: b64(ephemeralPub),
      senderIdentityDHPub: b64(myKeys.identityDHPub),
      spkId: 0, // will be filled by store
      otpKeyId: null,
    };
  }

  return { envelope, updatedSession };
}

export async function decryptMessage(
  envelope: EncryptedEnvelope,
  session: SessionState,
): Promise<{ plaintext: string; updatedSession: SessionState }> {
  const ck = fromb64(session.recvCk);
  const [newCk, msgKey] = await advanceChain(ck);

  const ciphertext = fromb64(envelope.ciphertext);
  const nonce      = fromb64(envelope.nonce);

  const plainBytes = nacl.secretbox.open(ciphertext, nonce, msgKey);
  if (!plainBytes) throw new Error('decryptMessage: authentication failed');

  const plaintext = new TextDecoder().decode(plainBytes);
  const updatedSession: SessionState = {
    ...session,
    recvCk: b64(newCk),
    recvIndex: session.recvIndex + 1,
  };

  return { plaintext, updatedSession };
}

// ─── Session persistence (SQLite) ─────────────────────────────────────────────

export async function loadSession(userId: string): Promise<SessionState | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ session: string }>(
    'SELECT session FROM signal_sessions WHERE user_id = ? AND device_id = 1',
    [userId],
  );
  if (!row) return null;
  return JSON.parse(row.session) as SessionState;
}

export async function saveSession(userId: string, session: SessionState): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO signal_sessions (user_id, device_id, session)
     VALUES (?, 1, ?)
     ON CONFLICT (user_id, device_id) DO UPDATE SET session = excluded.session`,
    [userId, JSON.stringify(session)],
  );
}

// ─── Safety numbers ───────────────────────────────────────────────────────────

/**
 * Returns a 60-digit safety number for display to the user.
 * Uses SHA-256 of both identity keys, formatted Signal-style.
 */
export async function computeSafetyNumbers(
  myIdentityPub: Uint8Array,
  theirIdentityPub: Uint8Array,
  myUserId: string,
  theirUserId: string,
): Promise<string> {
  // Deterministic ordering: always use alphabetically lower userId first
  const [firstId, firstKey, secondId, secondKey] =
    myUserId < theirUserId
      ? [myUserId, myIdentityPub, theirUserId, theirIdentityPub]
      : [theirUserId, theirIdentityPub, myUserId, myIdentityPub];

  const encode = (id: string, key: Uint8Array) => {
    const idBytes = new TextEncoder().encode(id);
    const buf = new Uint8Array(2 + idBytes.length + key.length);
    const view = new DataView(buf.buffer);
    view.setUint16(0, idBytes.length, false);
    buf.set(idBytes, 2);
    buf.set(key, 2 + idBytes.length);
    return buf;
  };

  const chunk1 = encode(firstId, firstKey);
  const chunk2 = encode(secondId, secondKey);

  async function fingerprint(chunk: Uint8Array): Promise<Uint8Array> {
    let data = chunk;
    for (let i = 0; i < 5200; i++) {
      const combined = new Uint8Array(data.length + chunk.length);
      combined.set(data);
      combined.set(chunk, data.length);
      data = new Uint8Array(await crypto.subtle.digest('SHA-512', toBuffer(combined)));
    }
    return data.slice(0, 30);
  }

  const [fp1, fp2] = await Promise.all([fingerprint(chunk1), fingerprint(chunk2)]);
  const combined = new Uint8Array(60);
  combined.set(fp1);
  combined.set(fp2, 30);

  // Format: 12 groups of 5 digits
  let digits = '';
  for (let i = 0; i < 60; i += 5) {
    const chunk = combined.slice(i, i + 5);
    const n = chunk.reduce((acc, b) => acc * 256 + b, 0) % 100000;
    digits += n.toString().padStart(5, '0');
    if (i + 5 < 60) digits += ' ';
  }
  return digits;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function fromb64(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, 'base64'));
}

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) { out.set(a, offset); offset += a.length; }
  return out;
}
