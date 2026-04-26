/**
 * Group Sender Key implementation.
 *
 * Each group member has their own chain key for outgoing messages.
 * Receiving side stores each member's chain key and advances it per message.
 *
 * Distribution: Sender Key state is encrypted with Signal session and sent
 * individually to each group member via `skd` WS message.
 */
import nacl from 'tweetnacl';
import { getSenderKey, saveSenderKey, type SenderKeyRow } from './db';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SenderKeyState {
  chainKey: Uint8Array;   // 32 bytes
  chainIndex: number;
}

export interface GroupEnvelope {
  ciphertext: string;   // base64 nacl.secretbox output
  nonce: string;        // base64 24 bytes
  senderKeyIndex: number;
}

// ─── HMAC-SHA256 ──────────────────────────────────────────────────────────────

function toBuffer(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', toBuffer(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, toBuffer(data));
  return new Uint8Array(sig);
}

/** Advance chain key once → [message_key, new_chain_key] */
async function advanceChain(chainKey: Uint8Array): Promise<[Uint8Array, Uint8Array]> {
  const msgKey  = await hmac(chainKey, new Uint8Array([0x01]));
  const newCk   = await hmac(chainKey, new Uint8Array([0x02]));
  return [msgKey, newCk];
}

/** Advance chain key N steps, collecting the message key at targetIndex */
async function advanceTo(
  state: SenderKeyState,
  targetIndex: number,
): Promise<[Uint8Array, SenderKeyState]> {
  let { chainKey, chainIndex } = state;

  if (targetIndex < chainIndex) {
    throw new Error(`senderKey: targetIndex ${targetIndex} < chainIndex ${chainIndex}`);
  }

  let msgKey: Uint8Array = new Uint8Array(32);
  for (let i = chainIndex; i <= targetIndex; i++) {
    [msgKey, chainKey] = await advanceChain(chainKey);
  }

  return [msgKey, { chainKey, chainIndex: targetIndex + 1 }];
}

// ─── Key generation ───────────────────────────────────────────────────────────

export function generateSenderKey(): SenderKeyState {
  return { chainKey: nacl.randomBytes(32), chainIndex: 0 };
}

// ─── Encrypt / decrypt ────────────────────────────────────────────────────────

export async function encryptGroupMessage(
  state: SenderKeyState,
  plaintext: string,
): Promise<{ envelope: GroupEnvelope; newState: SenderKeyState }> {
  const [msgKey, newChainKey] = await advanceChain(state.chainKey);
  const nonce = nacl.randomBytes(24);
  const msgBytes = new TextEncoder().encode(plaintext);
  const ciphertext = nacl.secretbox(msgBytes, nonce, msgKey);

  const newState: SenderKeyState = { chainKey: newChainKey, chainIndex: state.chainIndex + 1 };

  return {
    envelope: {
      ciphertext: b64(ciphertext),
      nonce: b64(nonce),
      senderKeyIndex: state.chainIndex,
    },
    newState,
  };
}

export async function decryptGroupMessage(
  state: SenderKeyState,
  envelope: GroupEnvelope,
): Promise<{ plaintext: string; newState: SenderKeyState }> {
  const [msgKey, newState] = await advanceTo(state, envelope.senderKeyIndex);

  const ciphertext = fromb64(envelope.ciphertext);
  const nonce      = fromb64(envelope.nonce);

  const plainBytes = nacl.secretbox.open(ciphertext, nonce, msgKey);
  if (!plainBytes) throw new Error('decryptGroupMessage: authentication failed');

  return {
    plaintext: new TextDecoder().decode(plainBytes),
    newState,
  };
}

// ─── Persistence ─────────────────────────────────────────────────────────────

export async function loadOrGenerateSenderKey(groupId: string, myUserId: string): Promise<SenderKeyState> {
  const row = await getSenderKey(groupId, myUserId);
  if (row) {
    return { chainKey: fromb64(row.chainKey), chainIndex: row.chainIndex };
  }
  const state = generateSenderKey();
  await persistSenderKey(groupId, myUserId, state);
  return state;
}

export async function persistSenderKey(
  groupId: string,
  userId: string,
  state: SenderKeyState,
): Promise<void> {
  await saveSenderKey({
    groupId,
    userId,
    chainKey: b64(state.chainKey),
    chainIndex: state.chainIndex,
  });
}

export async function loadSenderKey(
  groupId: string,
  userId: string,
): Promise<SenderKeyState | null> {
  const row = await getSenderKey(groupId, userId);
  if (!row) return null;
  return { chainKey: fromb64(row.chainKey), chainIndex: row.chainIndex };
}

/** Serialise sender key state for Signal-encrypted distribution to group members */
export function serialiseSKD(state: SenderKeyState): string {
  return JSON.stringify({ chainKey: b64(state.chainKey), chainIndex: state.chainIndex });
}

/** Deserialise received sender key distribution */
export function deserialiseSKD(json: string): SenderKeyState {
  const d = JSON.parse(json) as { chainKey: string; chainIndex: number };
  return { chainKey: fromb64(d.chainKey), chainIndex: d.chainIndex };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function b64(u: Uint8Array): string { return Buffer.from(u).toString('base64'); }
function fromb64(s: string): Uint8Array { return new Uint8Array(Buffer.from(s, 'base64')); }
