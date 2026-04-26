/**
 * Renders a single media attachment inside a chat message.
 * Downloads and decrypts lazily on first render.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Image, Pressable, StyleSheet, ActivityIndicator, Alert,
} from 'react-native';
import { Audio } from 'expo-av';
import { Text } from '@slovo/ui';
import type { MediaAttachment } from '../../services/media';
import { downloadMedia, formatSize } from '../../services/media';

interface Props {
  attachment: MediaAttachment;
  colors: {
    accent: string;
    text: string;
    textSecondary: string;
    surface: string;
    destructive: string;
    border: string;
  };
}

// ─── Image ────────────────────────────────────────────────────────────────────

export function ImageMessage({ attachment, colors }: Props) {
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    downloadMedia(attachment)
      .then(setUri)
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, [attachment.ref]);

  const aspect = attachment.width && attachment.height
    ? attachment.width / attachment.height
    : 1;
  const displayWidth = 220;
  const displayHeight = Math.round(displayWidth / aspect);

  if (loading) {
    return (
      <View style={[styles.imagePlaceholder, { width: displayWidth, height: Math.min(displayHeight, 280), backgroundColor: colors.surface }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (error || !uri) {
    return (
      <View style={[styles.imagePlaceholder, { width: displayWidth, height: 120, backgroundColor: colors.surface }]}>
        <Text variant="caption" color={colors.textSecondary}>Ошибка загрузки</Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={{ width: displayWidth, height: Math.min(displayHeight, 280), borderRadius: 8 }}
      resizeMode="cover"
    />
  );
}

// ─── Audio ────────────────────────────────────────────────────────────────────

export function AudioMessage({ attachment, colors }: Props) {
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [error, setError] = useState(false);
  const soundRef = useRef<Audio.Sound | null>(null);

  useEffect(() => {
    downloadMedia(attachment)
      .then(setUri)
      .catch(() => setError(true))
      .finally(() => setLoading(false));

    return () => {
      soundRef.current?.unloadAsync().catch(() => {});
    };
  }, [attachment.ref]);

  const togglePlay = useCallback(async () => {
    if (!uri) return;

    try {
      if (!soundRef.current) {
        await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
        const { sound } = await Audio.Sound.createAsync({ uri });
        soundRef.current = sound;
        sound.setOnPlaybackStatusUpdate((status) => {
          if (!status.isLoaded) return;
          setPosition(status.positionMillis / 1000);
          if (status.didJustFinish) {
            setPlaying(false);
            setPosition(0);
          }
        });
      }

      if (playing) {
        await soundRef.current.pauseAsync();
        setPlaying(false);
      } else {
        await soundRef.current.playAsync();
        setPlaying(true);
      }
    } catch {
      Alert.alert('Ошибка', 'Не удалось воспроизвести аудио.');
    }
  }, [uri, playing]);

  const duration = attachment.duration ?? 0;
  const progress = duration > 0 ? position / duration : 0;
  const timeLabel = formatTime(playing ? position : duration);

  return (
    <View style={[styles.audioRow, { backgroundColor: colors.surface }]}>
      <Pressable
        style={[styles.playBtn, { backgroundColor: colors.accent }]}
        onPress={togglePlay}
        disabled={loading || error}
      >
        {loading
          ? <ActivityIndicator size="small" color="#fff" />
          : <Text variant="label" color="#fff">{playing ? '⏸' : '▶'}</Text>
        }
      </Pressable>

      <View style={styles.audioRight}>
        <View style={[styles.waveformTrack, { backgroundColor: colors.border }]}>
          <View style={[styles.waveformFill, { backgroundColor: colors.accent, width: `${progress * 100}%` }]} />
        </View>
        <Text variant="caption" color={colors.textSecondary}>
          {error ? 'Ошибка' : timeLabel}
        </Text>
      </View>
    </View>
  );
}

// ─── Video ────────────────────────────────────────────────────────────────────

export function VideoMessage({ attachment, colors }: Props) {
  const [uri, setUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    downloadMedia(attachment)
      .then(setUri)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [attachment.ref]);

  return (
    <View style={[styles.videoContainer, { backgroundColor: colors.surface }]}>
      {loading || !uri
        ? <ActivityIndicator color={colors.accent} />
        : (
          <>
            <Image source={{ uri }} style={styles.videoThumb} resizeMode="cover" />
            <View style={styles.playOverlay}>
              <View style={[styles.playCircle, { backgroundColor: 'rgba(0,0,0,0.55)' }]}>
                <Text variant="heading" color="#fff">▶</Text>
              </View>
            </View>
          </>
        )
      }
      {attachment.duration && (
        <View style={styles.videoDuration}>
          <Text variant="caption" color="#fff">{formatTime(attachment.duration)}</Text>
        </View>
      )}
    </View>
  );
}

// ─── Document ─────────────────────────────────────────────────────────────────

export function DocumentMessage({ attachment, colors }: Props) {
  const [downloading, setDownloading] = useState(false);

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadMedia(attachment);
      Alert.alert('Готово', `Файл сохранён: ${attachment.name}`);
    } catch {
      Alert.alert('Ошибка', 'Не удалось скачать файл.');
    } finally {
      setDownloading(false);
    }
  }

  const ext = attachment.name.split('.').pop()?.toUpperCase() ?? 'FILE';

  return (
    <Pressable
      style={[styles.docRow, { backgroundColor: colors.surface }]}
      onPress={handleDownload}
    >
      <View style={[styles.docIcon, { backgroundColor: colors.accent }]}>
        <Text variant="caption" color="#fff" style={{ fontSize: 10 }}>{ext}</Text>
      </View>
      <View style={styles.docInfo}>
        <Text variant="label" color={colors.text} numberOfLines={1}>{attachment.name}</Text>
        <Text variant="caption" color={colors.textSecondary}>{formatSize(attachment.size)}</Text>
      </View>
      {downloading
        ? <ActivityIndicator size="small" color={colors.accent} />
        : <Text variant="label" color={colors.accent}>↓</Text>
      }
    </Pressable>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  imagePlaceholder: {
    borderRadius: 8, alignItems: 'center', justifyContent: 'center',
  },
  audioRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    padding: 10, borderRadius: 12, width: 220,
  },
  playBtn: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
  },
  audioRight: { flex: 1, gap: 4 },
  waveformTrack: { height: 3, borderRadius: 2, overflow: 'hidden' },
  waveformFill: { height: 3 },
  videoContainer: {
    width: 220, height: 160, borderRadius: 8,
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
  },
  videoThumb: { width: '100%', height: '100%' },
  playOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center', justifyContent: 'center',
  },
  playCircle: {
    width: 52, height: 52, borderRadius: 26,
    alignItems: 'center', justifyContent: 'center',
  },
  videoDuration: {
    position: 'absolute', bottom: 6, right: 8,
    backgroundColor: 'rgba(0,0,0,0.4)',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4,
  },
  docRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    padding: 10, borderRadius: 12, width: 240,
  },
  docIcon: {
    width: 40, height: 40, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  docInfo: { flex: 1, gap: 2 },
});
