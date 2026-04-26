import React, {
  useState, useEffect, useCallback, useRef, useMemo,
} from 'react';
import {
  View, FlatList, StyleSheet, SafeAreaView, TextInput, Pressable,
  KeyboardAvoidingView, Platform, Modal, Alert, ActivityIndicator,
  ActionSheetIOS,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { Text } from '@slovo/ui';
import { Typography, MessageBarHeight, Colors } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../store/auth';
import { useSignalStore } from '../../store/signal';
import { wsManager } from '../../services/ws';
import { conversations as convsApi } from '../../services/api';
import {
  getMessages, insertMessage, updateMessagePlaintext, updateMessageStatus,
  deleteMessageLocally, upsertConversation, updateConversationTimer,
  type LocalMessage,
} from '../../services/db';
import { pickImage, pickVideo, pickDocument, uploadMedia, type MediaAttachment } from '../../services/media';
import { ImageMessage, VideoMessage, AudioMessage, DocumentMessage } from './MediaMessage';
import type { ServerMessage } from '@slovo/protocol';

// ─── Disappearing timer options ───────────────────────────────────────────────

const TIMER_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: 'Выкл', value: null },
  { label: '30 сек', value: 30 },
  { label: '1 мин', value: 60 },
  { label: '1 час', value: 3600 },
  { label: '1 день', value: 86400 },
  { label: '1 нед', value: 604800 },
];

// ─── Component ────────────────────────────────────────────────────────────────

export default function ChatScreen() {
  const { id: peerId, name: peerName } = useLocalSearchParams<{ id: string; name: string }>();
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { user } = useAuthStore();
  const { encrypt, decrypt } = useSignalStore();

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<LocalMessage | null>(null);
  const [editing, setEditing] = useState<LocalMessage | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const [disappearingTimer, setDisappearingTimer] = useState<number | null>(null);
  const [showTimerModal, setShowTimerModal] = useState(false);
  const [menuMsg, setMenuMsg] = useState<LocalMessage | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const typingTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<FlatList<LocalMessage>>(null);

  const myId = user?.id ?? '';

  // ─── Init: get/create conversation, load history ───────────────────────────

  useEffect(() => {
    if (!peerId || !myId) return;

    (async () => {
      setLoading(true);
      try {
        const { conversationId: cid } = await convsApi.getOrCreate(peerId);
        if (!cid) return;
        setConversationId(cid);

        const msgs = await getMessages(cid, 50);
        setMessages(msgs.reverse());
      } catch {
        // Offline — try loading from cache
        setMessages([]);
      } finally {
        setLoading(false);
      }
    })();
  }, [peerId, myId]);

  // ─── WS event handling ─────────────────────────────────────────────────────

  useEffect(() => {
    if (!conversationId || !peerId) return;

    const off = wsManager.on(async (raw) => {
      const msg = raw as unknown as ServerMessage;

      if (msg.type === 'deliver' && msg.conversationId === conversationId) {
        // Decrypt and persist
        let plaintext = '[зашифровано]';
        let replyToId: string | null = null;
        let replyPreview: string | null = null;

        try {
          const json = await decrypt(msg.from, msg.ciphertext);
          const payload = JSON.parse(json) as { text: string; replyTo?: { msgId: string; preview: string } };
          plaintext = payload.text;
          if (payload.replyTo) {
            replyToId = payload.replyTo.msgId;
            replyPreview = payload.replyTo.preview;
          }
        } catch { /* keep placeholder */ }

        const localMsg: LocalMessage = {
          id: msg.msgId,
          conversationId: msg.conversationId,
          senderId: msg.from,
          plaintext,
          ciphertext: msg.ciphertext,
          mediaRef: msg.mediaRef ?? null,
          timestamp: msg.timestamp,
          expiresAt: msg.expiresIn ? Date.now() + msg.expiresIn * 1000 : null,
          editedAt: null,
          deletedLocally: false,
          status: 'delivered',
          replyToId,
          replyPreview,
        };

        await insertMessage(localMsg);
        await upsertConversation({
          id: msg.conversationId,
          type: 'direct',
          name: peerName ?? null,
          avatarUrl: null,
          lastMessageText: plaintext.slice(0, 80),
          lastMessageTime: msg.timestamp,
          unreadCount: 0,
          updatedAt: msg.timestamp,
        });

        setMessages((prev) => [...prev, localMsg]);

        // Auto-delete if disappearing timer active
        if (msg.expiresIn) {
          setTimeout(() => {
            void deleteMessageLocally(msg.msgId);
            setMessages((prev) => prev.filter((m) => m.id !== msg.msgId));
          }, msg.expiresIn * 1000);
        }

        wsManager.send({ type: 'ack', msgId: msg.msgId });
      }

      if (msg.type === 'delivered') {
        await updateMessageStatus(msg.msgId, 'delivered');
        setMessages((prev) =>
          prev.map((m) => m.id === msg.msgId ? { ...m, status: 'delivered' as const } : m),
        );
      }

      if (msg.type === 'edited' && conversationId) {
        let plaintext: string | undefined;
        try {
          const json = await decrypt(peerId, msg.newCiphertext);
          const payload = JSON.parse(json) as { text: string };
          plaintext = payload.text;
        } catch { /* ignore */ }

        await updateMessagePlaintext(msg.msgId, plaintext ?? '[изменено]', msg.editedAt);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.msgId
              ? { ...m, plaintext: plaintext ?? m.plaintext, editedAt: msg.editedAt }
              : m,
          ),
        );
      }

      if (msg.type === 'deleted') {
        await deleteMessageLocally(msg.msgId);
        setMessages((prev) => prev.filter((m) => m.id !== msg.msgId));
      }

      if (msg.type === 'typing' && msg.conversationId === conversationId && msg.userId === peerId) {
        setPeerTyping(msg.state === 'start');
      }
    });

    return () => { off(); };
  }, [conversationId, peerId, decrypt, peerName]);

  // ─── Send ──────────────────────────────────────────────────────────────────

  const handleSend = useCallback(async () => {
    const text = (editing ? draft : draft).trim();
    if (!text || !conversationId || !peerId) return;

    if (editing) {
      // Edit existing message
      const payload = JSON.stringify({ text });
      try {
        const newCiphertext = await encrypt(peerId, payload);
        wsManager.send({
          type: 'edit',
          msgId: editing.id,
          conversationId,
          to: peerId,
          newCiphertext,
        });
        await updateMessagePlaintext(editing.id, text, Date.now());
        setMessages((prev) =>
          prev.map((m) =>
            m.id === editing.id ? { ...m, plaintext: text, editedAt: Date.now() } : m,
          ),
        );
      } catch { /* ignore */ }
      setEditing(null);
      setDraft('');
      return;
    }

    const msgId = randomUUID();
    const timestamp = Date.now();
    const expiresIn = disappearingTimer ?? undefined;

    const payload = JSON.stringify({
      text,
      ...(replyTo && {
        replyTo: {
          msgId: replyTo.id,
          preview: (replyTo.plaintext ?? '').slice(0, 100),
        },
      }),
    });

    const localMsg: LocalMessage = {
      id: msgId,
      conversationId,
      senderId: myId,
      plaintext: text,
      ciphertext: '',
      mediaRef: null,
      timestamp,
      expiresAt: expiresIn ? timestamp + expiresIn * 1000 : null,
      editedAt: null,
      deletedLocally: false,
      status: 'sending',
      replyToId: replyTo?.id ?? null,
      replyPreview: replyTo ? (replyTo.plaintext ?? '').slice(0, 100) : null,
    };

    // Optimistic insert
    setMessages((prev) => [...prev, localMsg]);
    setDraft('');
    setReplyTo(null);

    try {
      const ciphertext = await encrypt(peerId, payload);
      await insertMessage({ ...localMsg, ciphertext });
      await upsertConversation({
        id: conversationId,
        type: 'direct',
        name: peerName ?? null,
        avatarUrl: null,
        lastMessageText: text.slice(0, 80),
        lastMessageTime: timestamp,
        unreadCount: 0,
        updatedAt: timestamp,
      });

      wsManager.send({
        type: 'send',
        msgId,
        to: peerId,
        conversationId,
        ciphertext,
        ...(expiresIn != null && { expiresIn }),
      });

      // Auto-delete self if disappearing
      if (expiresIn) {
        setTimeout(() => {
          void deleteMessageLocally(msgId);
          setMessages((prev) => prev.filter((m) => m.id !== msgId));
        }, expiresIn * 1000);
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) => m.id === msgId ? { ...m, status: 'failed' as const } : m),
      );
    }
  }, [draft, conversationId, peerId, myId, replyTo, editing, encrypt, disappearingTimer, peerName]);

  // ─── Media send ────────────────────────────────────────────────────────────

  const handleAttach = useCallback(() => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: ['Отмена', 'Фото', 'Видео', 'Документ'], cancelButtonIndex: 0 },
        async (idx) => {
          if (idx === 1) await sendMediaFile(await pickImage());
          if (idx === 2) await sendMediaFile(await pickVideo());
          if (idx === 3) await sendMediaFile(await pickDocument());
        },
      );
    } else {
      // Android: show custom modal or just pick image for simplicity
      pickImage().then((f) => sendMediaFile(f)).catch(() => {});
    }
  }, [conversationId, peerId]);

  const sendMediaFile = useCallback(async (file: Awaited<ReturnType<typeof pickImage>>) => {
    if (!file || !conversationId || !peerId) return;
    setUploadingMedia(true);

    try {
      const attachment = await uploadMedia(file);
      await sendWithAttachment(attachment);
    } catch {
      Alert.alert('Ошибка', 'Не удалось отправить медиафайл.');
    } finally {
      setUploadingMedia(false);
    }
  }, [conversationId, peerId]);

  const sendWithAttachment = useCallback(async (attachment: MediaAttachment) => {
    if (!conversationId || !peerId) return;

    const msgId = randomUUID();
    const timestamp = Date.now();
    const payload = JSON.stringify({ text: '', media: attachment });

    const localMsg: LocalMessage = {
      id: msgId,
      conversationId,
      senderId: myId,
      plaintext: `[${attachment.type}] ${attachment.name}`,
      ciphertext: '',
      mediaRef: attachment.ref,
      timestamp,
      expiresAt: null,
      editedAt: null,
      deletedLocally: false,
      status: 'sending',
      replyToId: null,
      replyPreview: null,
    };

    setMessages((prev) => [...prev, localMsg]);

    try {
      const ciphertext = await encrypt(peerId, payload);
      await insertMessage({ ...localMsg, ciphertext });
      wsManager.send({ type: 'send', msgId, to: peerId, conversationId, ciphertext, mediaRef: attachment.ref });
    } catch {
      setMessages((prev) => prev.map((m) => m.id === msgId ? { ...m, status: 'failed' as const } : m));
    }
  }, [conversationId, peerId, myId, encrypt]);

  // ─── Typing indicator ──────────────────────────────────────────────────────

  const handleDraftChange = useCallback((text: string) => {
    setDraft(text);
    if (!conversationId) return;

    wsManager.send({ type: 'typing', conversationId, state: 'start' });
    if (typingTimeout.current) clearTimeout(typingTimeout.current);
    typingTimeout.current = setTimeout(() => {
      wsManager.send({ type: 'typing', conversationId, state: 'stop' });
    }, 3000);
  }, [conversationId]);

  // ─── Long-press actions ────────────────────────────────────────────────────

  function openMenu(msg: LocalMessage) { setMenuMsg(msg); }

  function handleReply() {
    setReplyTo(menuMsg);
    setMenuMsg(null);
  }

  function handleEdit() {
    if (!menuMsg) return;
    setEditing(menuMsg);
    setDraft(menuMsg.plaintext ?? '');
    setMenuMsg(null);
  }

  function handleDeleteMsg() {
    if (!menuMsg || !conversationId || !peerId) return;
    const msg = menuMsg;
    setMenuMsg(null);

    Alert.alert('Удалить сообщение', 'Удалить у всех?', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          wsManager.send({ type: 'delete', msgId: msg.id, conversationId, to: peerId });
          await deleteMessageLocally(msg.id);
          setMessages((prev) => prev.filter((m) => m.id !== msg.id));
        },
      },
    ]);
  }

  // ─── Disappearing timer ────────────────────────────────────────────────────

  async function applyTimer(seconds: number | null) {
    setDisappearingTimer(seconds);
    setShowTimerModal(false);
    if (!conversationId) return;
    await updateConversationTimer(conversationId, seconds);
    try { await convsApi.setTimer(conversationId, seconds); } catch { /* offline ok */ }
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  const renderItem = useCallback(({ item }: { item: LocalMessage }) => (
    <MessageRow
      msg={item}
      isMine={item.senderId === myId}
      colors={colors}
      onLongPress={() => openMenu(item)}
    />
  ), [myId, colors]);

  const headerTitle = useMemo(() => {
    if (disappearingTimer) {
      const opt = TIMER_OPTIONS.find((o) => o.value === disappearingTimer);
      return `${peerName ?? 'Чат'} · ⏱ ${opt?.label ?? ''}`;
    }
    return peerName ?? 'Чат';
  }, [peerName, disappearingTimer]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text variant="label" color={colors.accent}>‹</Text>
        </Pressable>
        <Pressable style={styles.headerCenter} onPress={() => setShowTimerModal(true)}>
          <Text variant="label" color={colors.text} numberOfLines={1}>{headerTitle}</Text>
          {peerTyping && (
            <Text variant="caption" color={colors.textSecondary}>печатает…</Text>
          )}
        </Pressable>
        <Pressable
          style={styles.safeNumBtn}
          onPress={() => router.push({ pathname: '/(app)/safety-numbers', params: { peerId, peerName } })}
        >
          <Text variant="caption" color={colors.textSecondary}>🔒</Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={90}
      >
        {loading
          ? <ActivityIndicator style={{ flex: 1 }} color={colors.accent} />
          : (
            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={(item) => item.id}
              renderItem={renderItem}
              contentContainerStyle={styles.messageList}
              onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
              ListEmptyComponent={
                <View style={styles.emptyWrap}>
                  <Text variant="bodySmall" color={colors.textSecondary} style={{ textAlign: 'center' }}>
                    Начните переписку — она будет зашифрована на вашем устройстве.
                  </Text>
                </View>
              }
            />
          )
        }

        {/* Reply / edit bar */}
        {(replyTo || editing) && (
          <View style={[styles.replyBar, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
            <View style={[styles.replyAccent, { backgroundColor: colors.accent }]} />
            <View style={styles.replyContent}>
              <Text variant="caption" color={colors.accent}>
                {editing ? 'Редактирование' : `Ответ: ${replyTo?.plaintext?.slice(0, 60) ?? ''}`}
              </Text>
            </View>
            <Pressable onPress={() => { setReplyTo(null); setEditing(null); setDraft(''); }}>
              <Text variant="label" color={colors.textSecondary}>✕</Text>
            </Pressable>
          </View>
        )}

        {/* Input bar */}
        <View style={[styles.inputBar, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
          <Pressable
            style={[styles.attachBtn, { backgroundColor: colors.surface }]}
            onPress={handleAttach}
            disabled={uploadingMedia}
            accessibilityLabel="Прикрепить файл"
          >
            {uploadingMedia
              ? <ActivityIndicator size="small" color={colors.accent} />
              : <Text variant="label" color={colors.textSecondary}>＋</Text>
            }
          </Pressable>
          <TextInput
            style={[
              styles.textInput,
              { color: colors.text, backgroundColor: colors.surface, fontFamily: Typography.family.base, fontSize: Typography.size.base },
            ]}
            placeholder={editing ? 'Изменить сообщение…' : 'Сообщение'}
            placeholderTextColor={colors.textSecondary}
            value={draft}
            onChangeText={handleDraftChange}
            multiline
            maxLength={4096}
          />
          <Pressable
            style={[styles.sendBtn, { backgroundColor: draft.trim() ? colors.accent : colors.surface }]}
            onPress={handleSend}
            disabled={!draft.trim()}
            accessibilityLabel="Отправить"
          >
            <Text variant="label" color={draft.trim() ? '#fff' : colors.textSecondary}>
              {editing ? '✓' : '→'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* Long-press context menu */}
      <Modal visible={!!menuMsg} transparent animationType="fade" onRequestClose={() => setMenuMsg(null)}>
        <Pressable style={styles.menuOverlay} onPress={() => setMenuMsg(null)}>
          <View style={[styles.menuSheet, { backgroundColor: colors.surface }]}>
            <MenuItem label="Ответить" onPress={handleReply} colors={colors} />
            {menuMsg?.senderId === myId && (
              <MenuItem label="Редактировать" onPress={handleEdit} colors={colors} />
            )}
            {menuMsg?.senderId === myId && (
              <MenuItem label="Удалить у всех" onPress={handleDeleteMsg} colors={colors} destructive />
            )}
            <MenuItem label="Отмена" onPress={() => setMenuMsg(null)} colors={colors} />
          </View>
        </Pressable>
      </Modal>

      {/* Disappearing timer modal */}
      <Modal visible={showTimerModal} transparent animationType="fade" onRequestClose={() => setShowTimerModal(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setShowTimerModal(false)}>
          <View style={[styles.menuSheet, { backgroundColor: colors.surface }]}>
            <Text variant="label" color={colors.textSecondary} style={styles.timerTitle}>
              ТАЙМЕР ИСЧЕЗНОВЕНИЯ
            </Text>
            {TIMER_OPTIONS.map((opt) => (
              <MenuItem
                key={String(opt.value)}
                label={opt.label}
                onPress={() => applyTimer(opt.value)}
                colors={colors}
                selected={disappearingTimer === opt.value}
              />
            ))}
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

// ─── MessageRow ───────────────────────────────────────────────────────────────

function parseMediaFromPlaintext(msg: LocalMessage): MediaAttachment | null {
  if (!msg.mediaRef || !msg.plaintext) return null;
  // The media attachment details come from the decrypted payload stored at send time
  // For received messages, we need to re-parse from ciphertext — not available here.
  // We store type info in the plaintext label: "[image] name.jpg"
  const match = msg.plaintext.match(/^\[(image|video|audio|document)\] (.+)$/);
  if (!match) return null;
  return {
    ref: msg.mediaRef,
    key: '', // not stored here — only available from decrypted payload
    iv: '',
    type: match[1] as MediaAttachment['type'],
    mimeType: 'application/octet-stream',
    name: match[2],
    size: 0,
  };
}

function MessageRow({
  msg, isMine, colors, onLongPress,
}: {
  msg: LocalMessage;
  isMine: boolean;
  colors: typeof Colors.light;
  onLongPress: () => void;
}) {
  const time = new Date(msg.timestamp).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  const text = msg.plaintext ?? '🔒 зашифровано';
  const media = parseMediaFromPlaintext(msg);

  const content = (
    <View style={isMine ? styles.msgMine : styles.msgTheirs}>
      {msg.replyToId && (
        <View style={[styles.quotedBar, { borderLeftColor: isMine ? colors.accent : colors.textSecondary }]}>
          <Text variant="caption" color={colors.textSecondary} numberOfLines={1}>
            {msg.replyPreview ?? '…'}
          </Text>
        </View>
      )}

      {media
        ? <MediaPreview attachment={media} colors={colors} />
        : <Text variant="body" color={colors.text}>{text}</Text>
      }

      <View style={styles.metaRow}>
        {msg.editedAt && <Text variant="caption" color={colors.textSecondary}>изм.{'  '}</Text>}
        <Text variant="caption" color={colors.textSecondary}>{time}</Text>
        {isMine && msg.status === 'sending' && <Text variant="caption" color={colors.textSecondary}>{'  '}·</Text>}
        {isMine && msg.status === 'delivered' && <Text variant="caption" color={colors.accent}>{'  '}✓✓</Text>}
        {isMine && msg.status === 'failed' && <Text variant="caption" color={colors.destructive}>{'  '}!</Text>}
      </View>
    </View>
  );

  return (
    <Pressable onLongPress={onLongPress} delayLongPress={400}>
      {isMine
        ? <View style={[styles.msgRow, styles.msgRowMine]}>{content}</View>
        : (
          <View style={[styles.msgRow, styles.msgRowTheirs]}>
            <View style={[styles.accentBar, { backgroundColor: colors.accent }]} />
            {content}
          </View>
        )
      }
    </Pressable>
  );
}

function MediaPreview({ attachment, colors }: { attachment: MediaAttachment; colors: typeof Colors.light }) {
  if (!attachment.key) {
    // No key available (legacy or error) — show placeholder
    return (
      <View style={[styles.mediaPlaceholder, { backgroundColor: colors.surface }]}>
        <Text variant="caption" color={colors.textSecondary}>
          {attachment.type === 'image' ? '🖼' : attachment.type === 'video' ? '🎬' : attachment.type === 'audio' ? '🎵' : '📄'}{' '}
          {attachment.name}
        </Text>
      </View>
    );
  }
  switch (attachment.type) {
    case 'image': return <ImageMessage attachment={attachment} colors={colors} />;
    case 'video': return <VideoMessage attachment={attachment} colors={colors} />;
    case 'audio': return <AudioMessage attachment={attachment} colors={colors} />;
    case 'document': return <DocumentMessage attachment={attachment} colors={colors} />;
  }
}

// ─── MenuItem ─────────────────────────────────────────────────────────────────

function MenuItem({
  label, onPress, colors, destructive, selected,
}: {
  label: string;
  onPress: () => void;
  colors: typeof Colors.light;
  destructive?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.menuItem,
        { borderBottomColor: colors.border },
        pressed && { backgroundColor: colors.background },
      ]}
      onPress={onPress}
    >
      <Text
        variant="body"
        color={destructive ? colors.destructive : selected ? colors.accent : colors.text}
      >
        {label}
      </Text>
      {selected && <Text variant="caption" color={colors.accent}>✓</Text>}
    </Pressable>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { paddingHorizontal: 8, paddingVertical: 4, minWidth: 32 },
  headerCenter: { flex: 1, alignItems: 'center', gap: 2 },
  safeNumBtn: { paddingHorizontal: 8, paddingVertical: 4, minWidth: 32, alignItems: 'flex-end' },
  kav: { flex: 1 },
  messageList: { paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 80, paddingHorizontal: 48 },
  msgRow: { flexDirection: 'row', marginVertical: 2 },
  msgRowMine: { justifyContent: 'flex-end' },
  msgRowTheirs: { justifyContent: 'flex-start', alignItems: 'flex-start', gap: 8 },
  msgMine: { maxWidth: '80%', alignItems: 'flex-end', gap: 2 },
  msgTheirs: { maxWidth: '80%', gap: 2 },
  accentBar: { width: MessageBarHeight, borderRadius: 2, alignSelf: 'stretch' },
  metaRow: { flexDirection: 'row', alignItems: 'center' },
  quotedBar: {
    borderLeftWidth: 2, paddingLeft: 8, paddingVertical: 2,
    marginBottom: 4, opacity: 0.8,
  },
  replyBar: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 12, paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyAccent: { width: 2, alignSelf: 'stretch', borderRadius: 1 },
  replyContent: { flex: 1 },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end',
    paddingHorizontal: 12, paddingVertical: 8, gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  attachBtn: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
  },
  textInput: {
    flex: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, maxHeight: 120,
  },
  sendBtn: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
  },
  mediaPlaceholder: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8,
  },
  menuOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end',
  },
  menuSheet: {
    borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: 32,
  },
  menuItem: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 24, paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  timerTitle: { paddingHorizontal: 24, paddingVertical: 12 },
});
