/**
 * WebRTC voice call state.
 *
 * Signaling flow:
 *  Caller: startCall → createOffer → callOffer WS → onCallAnswer → connected
 *  Callee: onCallOffer (incoming) → acceptCall → createAnswer → callAnswer WS → connected
 *
 * ICE candidates are exchanged in parallel and buffered if remote description
 * isn't set yet (callee side before acceptCall).
 */
import { create } from 'zustand';
import {
  RTCPeerConnection,
  RTCIceCandidate,
  RTCSessionDescription,
  mediaDevices,
  type MediaStream,
} from 'react-native-webrtc';
import { wsManager } from '../services/ws';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export type CallStatus = 'idle' | 'incoming' | 'outgoing' | 'active';

// RTCPeerConnection instance held outside Zustand to avoid serialization
let _pc: RTCPeerConnection | null = null;

interface CallState {
  status: CallStatus;
  peerId: string | null;
  peerName: string | null;
  conversationId: string | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isSpeakerOn: boolean;
  /** Buffered ICE candidates received before remote description was set */
  _iceBuf: string[];
  /** SDP offer from caller, held until callee accepts */
  _pendingOffer: string | null;

  startCall(peerId: string, peerName: string, conversationId: string): Promise<void>;
  acceptCall(): Promise<void>;
  rejectCall(): void;
  endCall(): void;
  toggleMute(): void;
  toggleSpeaker(): void;

  // Called from global WS listener
  onCallOffer(from: string, conversationId: string, sdp: string, peerName: string): void;
  onCallAnswer(sdp: string): Promise<void>;
  onCallIce(candidate: string): Promise<void>;
  onCallEnd(): void;
}

async function getAudioStream(): Promise<MediaStream> {
  return mediaDevices.getUserMedia({ audio: true, video: false }) as Promise<MediaStream>;
}

function closePc() {
  if (_pc) {
    _pc.close();
    _pc = null;
  }
}

function buildPc(
  onIceCandidate: (cand: string) => void,
  onRemoteStream: (stream: MediaStream) => void,
): RTCPeerConnection {
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

  pc.addEventListener('icecandidate', (ev: { candidate: RTCIceCandidate | null }) => {
    if (ev.candidate) {
      onIceCandidate(JSON.stringify(ev.candidate.toJSON()));
    }
  });

  pc.addEventListener('track', (ev: { streams: MediaStream[] }) => {
    if (ev.streams?.[0]) {
      onRemoteStream(ev.streams[0]);
    }
  });

  return pc;
}

export const useCallStore = create<CallState>((set, get) => ({
  status: 'idle',
  peerId: null,
  peerName: null,
  conversationId: null,
  localStream: null,
  remoteStream: null,
  isMuted: false,
  isSpeakerOn: false,
  _iceBuf: [],
  _pendingOffer: null,

  // ── Caller initiates a call ────────────────────────────────────────────────

  async startCall(peerId, peerName, conversationId) {
    closePc();

    const localStream = await getAudioStream();

    _pc = buildPc(
      (cand) => wsManager.send({ type: 'callIce', to: peerId, conversationId, candidate: cand }),
      (remoteStream) => set({ remoteStream }),
    );

    for (const track of localStream.getTracks()) {
      _pc.addTrack(track, localStream);
    }

    const offerDesc = await _pc.createOffer({ offerToReceiveAudio: true });
    await _pc.setLocalDescription(offerDesc);

    wsManager.send({
      type: 'callOffer',
      to: peerId,
      conversationId,
      sdp: offerDesc.sdp ?? '',
      peerName, // will be overridden by server with caller's actual display name — sent as hint
    });

    set({ status: 'outgoing', peerId, peerName, conversationId, localStream, remoteStream: null, _iceBuf: [] });
  },

  // ── Callee accepts incoming call ───────────────────────────────────────────

  async acceptCall() {
    const { peerId, conversationId, _pendingOffer, _iceBuf } = get();
    if (!peerId || !conversationId || !_pendingOffer) return;

    closePc();
    const localStream = await getAudioStream();

    _pc = buildPc(
      (cand) => wsManager.send({ type: 'callIce', to: peerId, conversationId, candidate: cand }),
      (remoteStream) => set({ remoteStream }),
    );

    for (const track of localStream.getTracks()) {
      _pc.addTrack(track, localStream);
    }

    await _pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: _pendingOffer }));

    // Drain buffered ICE candidates
    for (const raw of _iceBuf) {
      const parsed = JSON.parse(raw) as RTCIceCandidateInit;
      await _pc.addIceCandidate(new RTCIceCandidate(parsed));
    }

    const answerDesc = await _pc.createAnswer();
    await _pc.setLocalDescription(answerDesc);

    wsManager.send({ type: 'callAnswer', to: peerId, conversationId, sdp: answerDesc.sdp ?? '' });

    set({ status: 'active', localStream, remoteStream: null, _iceBuf: [], _pendingOffer: null });
  },

  // ── Callee rejects ─────────────────────────────────────────────────────────

  rejectCall() {
    const { peerId, conversationId } = get();
    if (peerId && conversationId) {
      wsManager.send({ type: 'callEnd', to: peerId, conversationId });
    }
    get().localStream?.getTracks().forEach((t) => t.stop());
    closePc();
    set({ status: 'idle', peerId: null, peerName: null, conversationId: null, localStream: null, remoteStream: null, _pendingOffer: null, _iceBuf: [] });
  },

  // ── Either party ends the call ─────────────────────────────────────────────

  endCall() {
    const { peerId, conversationId } = get();
    if (peerId && conversationId) {
      wsManager.send({ type: 'callEnd', to: peerId, conversationId });
    }
    get().localStream?.getTracks().forEach((t) => t.stop());
    closePc();
    set({ status: 'idle', peerId: null, peerName: null, conversationId: null, localStream: null, remoteStream: null, _pendingOffer: null, _iceBuf: [] });
  },

  // ── Controls ───────────────────────────────────────────────────────────────

  toggleMute() {
    const { localStream, isMuted } = get();
    localStream?.getAudioTracks().forEach((t) => { t.enabled = isMuted; });
    set({ isMuted: !isMuted });
  },

  toggleSpeaker() {
    set((s) => ({ isSpeakerOn: !s.isSpeakerOn }));
  },

  // ── Incoming signaling handlers (called from WS listener) ─────────────────

  onCallOffer(from, conversationId, sdp, peerName) {
    const { status } = get();
    if (status !== 'idle') {
      // Already in a call — reject automatically
      wsManager.send({ type: 'callEnd', to: from, conversationId });
      return;
    }
    set({ status: 'incoming', peerId: from, peerName, conversationId, _pendingOffer: sdp, _iceBuf: [] });
  },

  async onCallAnswer(sdp) {
    if (!_pc) return;
    await _pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp }));

    // Drain any ICE candidates buffered before answer arrived
    const { _iceBuf, peerId, conversationId } = get();
    for (const raw of _iceBuf) {
      const parsed = JSON.parse(raw) as RTCIceCandidateInit;
      await _pc.addIceCandidate(new RTCIceCandidate(parsed));
    }
    set({ status: 'active', _iceBuf: [] });
  },

  async onCallIce(candidate) {
    if (!_pc || !_pc.remoteDescription) {
      // Buffer until remote description is set
      set((s) => ({ _iceBuf: [...s._iceBuf, candidate] }));
      return;
    }
    const parsed = JSON.parse(candidate) as RTCIceCandidateInit;
    await _pc.addIceCandidate(new RTCIceCandidate(parsed));
  },

  onCallEnd() {
    get().localStream?.getTracks().forEach((t) => t.stop());
    closePc();
    set({ status: 'idle', peerId: null, peerName: null, conversationId: null, localStream: null, remoteStream: null, _pendingOffer: null, _iceBuf: [] });
  },
}));
