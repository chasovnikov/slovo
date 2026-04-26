import { create } from 'zustand';
import { keys as keysApi } from '../services/api';
import {
  generateDeviceKeys,
  generateOneTimePreKeys,
  loadDeviceKeys,
  saveDeviceKeys,
  loadSession,
  saveSession,
  initSessionAsSender,
  initSessionAsRecipient,
  encryptMessage,
  decryptMessage,
  computeSafetyNumbers,
  type DeviceKeys,
  type EncryptedEnvelope,
} from '../services/signal';
import {
  loadOrGenerateSenderKey,
  persistSenderKey,
  loadSenderKey,
  encryptGroupMessage,
  decryptGroupMessage,
  serialiseSKD,
  deserialiseSKD,
} from '../services/senderKey';
import { toBase64, fromBase64 } from '@slovo/crypto';
import type { SignalPreKeyBundle } from '@slovo/protocol';
import { wsManager } from '../services/ws';

// ─── Store interface ──────────────────────────────────────────────────────────

interface SignalState {
  deviceKeys: DeviceKeys | null;
  keysRegistered: boolean;

  loadOrGenerate(): Promise<void>;
  registerIfNeeded(): Promise<void>;

  /** Encrypt for a direct-chat recipient (X3DH + symmetric ratchet). */
  encrypt(recipientId: string, plaintext: string): Promise<string>;
  decrypt(senderId: string, envelopeJson: string, senderIdentityDHPub?: string): Promise<string>;

  /** Encrypt with Sender Key for a group message. Returns envelope JSON + senderKeyIndex. */
  encryptGroup(groupId: string, myUserId: string, plaintext: string): Promise<{ envelopeJson: string; senderKeyIndex: number }>;

  /** Decrypt a group message using the sender's stored Sender Key. */
  decryptGroup(groupId: string, senderId: string, envelopeJson: string): Promise<string>;

  /**
   * Send Sender Key Distribution to every group member.
   * Call after group creation or when a new member is added.
   */
  distributeSenderKey(groupId: string, myUserId: string, memberIds: string[]): Promise<void>;

  /** Store a received Sender Key Distribution (decrypted via Signal session). */
  receiveSKD(groupId: string, fromUserId: string, encryptedSkd: string): Promise<void>;

  safetyNumbers(peerId: string): Promise<string>;
}

// ─── Store implementation ─────────────────────────────────────────────────────

export const useSignalStore = create<SignalState>((set, get) => ({
  deviceKeys: null,
  keysRegistered: false,

  async loadOrGenerate() {
    let keys = await loadDeviceKeys();
    if (!keys) {
      keys = generateDeviceKeys();
      // Generate 100 one-time prekeys and store private halves
      const otpBatch = generateOneTimePreKeys(100);
      for (const { keyId, priv } of otpBatch) {
        keys.otpPriv[keyId] = Buffer.from(priv).toString('base64');
      }
      await saveDeviceKeys(keys);
    }
    set({ deviceKeys: keys });
  },

  async registerIfNeeded() {
    const { deviceKeys } = get();
    if (!deviceKeys) return;

    // Check if we already have keys on the server
    const count = await keysApi.count();
    if (count.count > 0) {
      set({ keysRegistered: true });
      return;
    }

    // Upload prekey bundle
    const otpBatch = generateOneTimePreKeys(100);
    // Save new OTP private keys to device
    for (const { keyId, priv } of otpBatch) {
      deviceKeys.otpPriv[keyId] = Buffer.from(priv).toString('base64');
    }
    await saveDeviceKeys(deviceKeys);

    await keysApi.register({
      identityKey: Buffer.from(deviceKeys.identityDHPub).toString('base64'),
      registrationId: deviceKeys.registrationId,
      signedPreKey: {
        keyId: deviceKeys.spkId,
        publicKey: Buffer.from(deviceKeys.spkPub).toString('base64'),
        signature: Buffer.from(deviceKeys.spkSig).toString('base64'),
      },
      oneTimePreKeys: otpBatch.map(({ keyId, pub }) => ({
        keyId,
        publicKey: Buffer.from(pub).toString('base64'),
      })),
    });

    set({ deviceKeys, keysRegistered: true });
  },

  async encrypt(recipientId, plaintext) {
    const { deviceKeys } = get();
    if (!deviceKeys) throw new Error('Signal keys not initialised');

    let session = await loadSession(recipientId);
    let isFirst = false;
    let ephemeralPub: Uint8Array | undefined;

    if (!session) {
      // X3DH: fetch recipient's prekey bundle and establish session
      const bundle = await keysApi.getBundle(recipientId);
      const result = await initSessionAsSender(deviceKeys, bundle as SignalPreKeyBundle & { identityDHPub?: string });
      session = result.session;
      ephemeralPub = result.ephemeralPub;
      isFirst = true;
    }

    const { envelope, updatedSession } = await encryptMessage(
      plaintext,
      session,
      deviceKeys,
      isFirst,
      ephemeralPub,
    );

    if (isFirst && envelope.prekey) {
      envelope.prekey.spkId = deviceKeys.spkId;
      envelope.prekey.otpKeyId = null; // server will tell us which OTP was used
    }

    await saveSession(recipientId, updatedSession);
    return JSON.stringify(envelope);
  },

  async decrypt(senderId, envelopeJson, senderIdentityDHPub) {
    const { deviceKeys } = get();
    if (!deviceKeys) throw new Error('Signal keys not initialised');

    const envelope = JSON.parse(envelopeJson) as EncryptedEnvelope;

    let session = await loadSession(senderId);

    if (!session && envelope.prekey) {
      // First message from this sender — establish inbound session from PreKey header
      const senderIKPub = senderIdentityDHPub
        ? new Uint8Array(Buffer.from(senderIdentityDHPub, 'base64'))
        : new Uint8Array(Buffer.from(envelope.prekey.senderIdentityDHPub, 'base64'));

      const ephPub = new Uint8Array(Buffer.from(envelope.prekey.ephemeralPub, 'base64'));

      session = await initSessionAsRecipient(
        deviceKeys,
        senderIKPub,
        ephPub,
        envelope.prekey.otpKeyId,
      );
      // Save updated keys (consumed OTP prekey removed)
      await saveDeviceKeys(deviceKeys);
    }

    if (!session) throw new Error('No session and no prekey header — cannot decrypt');

    const { plaintext, updatedSession } = await decryptMessage(envelope, session);
    await saveSession(senderId, updatedSession);
    return plaintext;
  },

  async encryptGroup(groupId, myUserId, plaintext) {
    const state = await loadOrGenerateSenderKey(groupId, myUserId);
    const { envelope, newState } = await encryptGroupMessage(state, plaintext);
    await persistSenderKey(groupId, myUserId, newState);
    return { envelopeJson: JSON.stringify(envelope), senderKeyIndex: envelope.senderKeyIndex };
  },

  async decryptGroup(groupId, senderId, envelopeJson) {
    const state = await loadSenderKey(groupId, senderId);
    if (!state) throw new Error(`No sender key for ${senderId} in group ${groupId}`);
    const envelope = JSON.parse(envelopeJson) as import('../services/senderKey').GroupEnvelope;
    const { plaintext, newState } = await decryptGroupMessage(state, envelope);
    await persistSenderKey(groupId, senderId, newState);
    return plaintext;
  },

  async distributeSenderKey(groupId, myUserId, memberIds) {
    const state = await loadOrGenerateSenderKey(groupId, myUserId);
    const skdJson = serialiseSKD(state);
    for (const memberId of memberIds) {
      try {
        const ciphertext = await get().encrypt(memberId, skdJson);
        wsManager.send({ type: 'skd', conversationId: groupId, to: memberId, ciphertext });
      } catch {
        // Best-effort — member may be offline or have no session yet
      }
    }
  },

  async receiveSKD(groupId, fromUserId, encryptedSkd) {
    try {
      const skdJson = await get().decrypt(fromUserId, encryptedSkd);
      const state = deserialiseSKD(skdJson);
      await persistSenderKey(groupId, fromUserId, state);
    } catch {
      // Ignore malformed or undecodable SKD
    }
  },

  async safetyNumbers(peerId) {
    const { deviceKeys } = get();
    if (!deviceKeys) throw new Error('Signal keys not initialised');

    const session = await loadSession(peerId);
    if (!session) throw new Error('No session with this peer yet');

    const theirIdentityPub = new Uint8Array(Buffer.from(session.theirIdentityDHPub, 'base64'));
    return computeSafetyNumbers(
      deviceKeys.identityDHPub,
      theirIdentityPub,
      'me',
      peerId,
    );
  },
}));
