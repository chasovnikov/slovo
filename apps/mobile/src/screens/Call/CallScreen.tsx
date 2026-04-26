import React, { useEffect, useRef, useState } from 'react';
import {
  View, StyleSheet, SafeAreaView, Pressable, Vibration,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Text } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useCallStore, type CallStatus } from '../../store/call';

// ─── Duration timer ───────────────────────────────────────────────────────────

function useDuration(running: boolean): string {
  const [seconds, setSeconds] = useState(0);
  const ref = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (running) {
      setSeconds(0);
      ref.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } else {
      if (ref.current) clearInterval(ref.current);
      setSeconds(0);
    }
    return () => { if (ref.current) clearInterval(ref.current); };
  }, [running]);

  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CallScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { status, peerName, isMuted, isSpeakerOn, acceptCall, rejectCall, endCall, toggleMute, toggleSpeaker } = useCallStore();
  const duration = useDuration(status === 'active');

  // Vibrate on incoming call
  useEffect(() => {
    if (status === 'incoming') {
      const pattern = [0, 500, 300, 500];
      Vibration.vibrate(pattern, true);
      return () => Vibration.cancel();
    }
    return undefined;
  }, [status]);

  // Navigate away when call ends
  useEffect(() => {
    if (status === 'idle') {
      router.back();
    }
  }, [status]);

  const statusLabel = (): string => {
    switch (status as CallStatus) {
      case 'incoming': return 'Входящий звонок…';
      case 'outgoing': return 'Вызов…';
      case 'active': return duration;
      default: return '';
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      {/* Peer info */}
      <View style={styles.peerSection}>
        <View style={[styles.avatar, { backgroundColor: colors.accent }]}>
          <Text variant="heading" color="#fff">
            {(peerName ?? '?').charAt(0).toUpperCase()}
          </Text>
        </View>
        <Text variant="heading" color={colors.text} style={styles.peerName}>
          {peerName ?? '…'}
        </Text>
        <Text variant="body" color={colors.textSecondary}>{statusLabel()}</Text>
      </View>

      {/* Controls */}
      {status === 'incoming' ? (
        <View style={styles.incomingButtons}>
          <CallButton
            icon="✕"
            label="Отклонить"
            color="#e53935"
            onPress={() => { rejectCall(); }}
          />
          <CallButton
            icon="✓"
            label="Принять"
            color="#43a047"
            onPress={() => { void acceptCall(); }}
          />
        </View>
      ) : (
        <View style={styles.activeButtons}>
          <CallButton
            icon={isMuted ? '🔇' : '🎙'}
            label={isMuted ? 'Вкл звук' : 'Выкл звук'}
            color={isMuted ? colors.destructive : colors.surface}
            onPress={toggleMute}
            small
          />
          <CallButton
            icon="✕"
            label="Завершить"
            color="#e53935"
            onPress={() => { endCall(); }}
          />
          <CallButton
            icon={isSpeakerOn ? '🔊' : '📱'}
            label={isSpeakerOn ? 'Динамик' : 'Трубка'}
            color={isSpeakerOn ? colors.accent : colors.surface}
            onPress={toggleSpeaker}
            small
          />
        </View>
      )}

      {/* Cancel outgoing */}
      {status === 'outgoing' && (
        <Pressable onPress={() => { endCall(); }} style={styles.cancelWrap}>
          <Text variant="body" color={colors.textSecondary}>Отмена</Text>
        </Pressable>
      )}
    </SafeAreaView>
  );
}

// ─── CallButton ───────────────────────────────────────────────────────────────

function CallButton({
  icon, label, color, onPress, small,
}: {
  icon: string;
  label: string;
  color: string;
  onPress: () => void;
  small?: boolean;
}) {
  const size = small ? 56 : 72;
  return (
    <Pressable style={styles.btnWrap} onPress={onPress}>
      <View style={[styles.btn, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]}>
        <Text variant={small ? 'body' : 'heading'} color="#fff">{icon}</Text>
      </View>
      <Text variant="caption" color="#fff" style={styles.btnLabel}>{label}</Text>
    </Pressable>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1 },
  peerSection: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16,
  },
  avatar: {
    width: 100, height: 100, borderRadius: 50,
    alignItems: 'center', justifyContent: 'center',
  },
  peerName: { marginTop: 8 },
  incomingButtons: {
    flexDirection: 'row', justifyContent: 'space-around',
    paddingHorizontal: 48, paddingBottom: 60,
  },
  activeButtons: {
    flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center',
    paddingHorizontal: 32, paddingBottom: 60,
  },
  btnWrap: { alignItems: 'center', gap: 8 },
  btn: { alignItems: 'center', justifyContent: 'center' },
  btnLabel: { opacity: 0.85 },
  cancelWrap: { alignItems: 'center', paddingBottom: 24 },
});
