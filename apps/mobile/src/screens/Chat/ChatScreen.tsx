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
import { useCallStore } from '../../store/call';
import { wsManager } from '../../services/ws';
import { conversations as convsApi } from '../../services/api';
import {
  getMessages, insertMessage, updateMessagePlaintext, updateMessageStatus,
  deleteMessageLocally, upsertConversation, updateConversationTimer,
  getGroupMembers,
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
  /**
   * Params:
   *  id        — for direct: peerId (userId); for group: conversationId
   *  name      — display name (peer name or group name)
   *  type      — 'group' | 'direct' (default direct)
   */
  const { id, name: paramName, type: paramType } = useLocalSearchParams<{ id: string; name: string; type?: string }>();
  const isGroup = paramType === 'group';
  const peerId = isGroup ? undefined : id;       // userId of the other person (direct only)
  const groupId = isGroup ? id : undefined;      // conversationId (group only)

  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { user } = useAuthStore();
  const { encrypt, decrypt, encryptGroup, decryptGroup, receiveSKD } = useSignalStore();
  const { startCall, status: callStatus } = useCallStore();

  const [conversationId, setConversationId] = useState<string | null>(isGroup ? (groupId ?? null) : null);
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
  // Map memberId → displayName for group sender labels
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});

  const typingTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<FlatList<LocalMessage>>(null);

  const myId = user?.id ?? '';

  // ─── Init ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!myId) return;

    (async () => {
      setLoading(true);
      try {
        let convId = conversationId;

        if (!isGroup && peerId) {
          const { conversationId: cid } = await convsApi.getOrCreate(peerId);
          if (!cid) return;
          convId = cid;
          setConversationId(cid);
        }

        if (convId) {
          const msgs = await getMessages(convId, 50);
          setMessages(msgs.reverse());
        }

        // Load group member names for sender labels
        if (isGroup && groupId) {
          const members = await getGroupMembers(groupId);
          const names: Record<string, string> = {};
          for (const m of members) names[m.userId] = m.displayName;
          setMemberNames(names);
        }
      } catch {
        setMessages([]);
      } finally {
        setLoading(false);
      }
    })();
  }, [peerId, groupId, myId, isGroup]);

  // ─── WS event handling ─────────────────────────────────────────────────────

  useEffect(() => {
    if (!conversationId) return;

    const off = wsManager.on(async (raw) => {
      const msg = raw as unknown as ServerMessage;

      // ── Sender Key Distribution ──
      if (msg.type === 'skd' && msg.conversationId === conversationId) {
        await receiveSKD(msg.conversationId, msg.from, msg.ciphertext);
        return;
      }

      if (msg.type === 'deliver' && msg.conversationId === conversationId) {
        let plaintext = '[зашифровано]';
        let replyToId: string | null = null;
        let replyPreview: string | null = null;

        try {
          let json: string;
          if (isGroup) {
            // Group: msg.ciphertext is a GroupEnvelope JSON
            json = await decryptGroup(conversationId, msg.from, msg.ciphertext);
          } else {
            json = await decrypt(msg.from, msg.ciphertext);
          }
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
          type: isGroup ? 'group' : 'direct',
          name: paramName ?? null,
          avatarUrl: null,
          lastMessageText: plaintext.slice(0, 80),
          lastMessageTime: msg.timestamp,
          unreadCount: 0,
          updatedAt: msg.timestamp,
        });

        setMessages((prev) => [...prev, localMsg]);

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

      if (msg.type === 'edited' && !isGroup && peerId) {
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

      if (msg.type === 'typing' && msg.conversationId === conversationId) {
        if (!isGroup && msg.userId === peerId) setPeerTyping(msg.state === 'start');
      }
    });

    return () => { off(); };
  }, [conversationId, peerId, groupId, isGroup, decrypt, decryptGroup, receiveSKD, paramName]);

  // ─── Send ──────────────────────────────────────────────────────────────────

  const handleSend = useCallback(async () => {
    const text = draft.trim();
    if (!text || !conversationId) return;

    if (editing && !isGroup && peerId) {
      const payload = JSON.stringify({ text });
      try {
        const newCiphertext = await encrypt(peerId, payload);
        wsManager.send({ type: 'edit', msgId: editing.id, conversationId, to: peerId, newCiphertext });
        await updateMessagePlaintext(editing.id, text, Date.now());
        setMessages((prev) =>
          prev.map((m) => m.id === editing.id ? { ...m, plaintext: text, editedAt: Date.now() } : m),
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
      ...(replyTo && { replyTo: { msgId: replyTo.id, preview: (replyTo.plaintext ?? '').slice(0, 100) } }),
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

    setMessages((prev) => [...prev, localMsg]);
    setDraft('');
    setReplyTo(null);

    try {
      let ciphertext: string;
      let senderKeyIndex: number | undefined;

      if (isGroup) {
        const result = await encryptGroup(conversationId, myId, payload);
        ciphertext = result.envelopeJson;
        senderKeyIndex = result.senderKeyIndex;
      } else {
        ciphertext = await encrypt(peerId!, payload);
      }

      await insertMessage({ ...localMsg, ciphertext });
      await upsertConversation({
        id: conversationId,
        type: isGroup ? 'group' : 'direct',
        name: paramName ?? null,
        avatarUrl: null,
        lastMessageText: text.slice(0, 80),
        lastMessageTime: timestamp,
        unreadCount: 0,
        updatedAt: timestamp,
      });

      wsManager.send({
        type: 'send',
        msgId,
        ...(peerId && { to: peerId }),
        conversationId,
        ciphertext,
        ...(expiresIn != null && { expiresIn }),
        ...(senderKeyIndex !== undefined && { senderKeyIndex }),
      });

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
  }, [draft, conversationId, peerId, groupId, myId, isGroup, replyTo, editing, encrypt, encryptGroup, disappearingTimer, paramName]);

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
      pickImage().then((f) => sendMediaFile(f)).catch(() => {});
    }
  }, [conversationId, peerId]);

  const sendMediaFile = useCallback(async (file: Awaited<ReturnType<typeof pickImage>>) => {
    if (!file || !conversationId) return;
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
    if (!conversationId) return;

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
      let ciphertext: string;
      let senderKeyIndex: number | undefined;

      if (isGroup) {
        const result = await encryptGroup(conversationId, myId, payload);
        ciphertext = result.envelopeJson;
        senderKeyIndex = result.senderKeyIndex;
      } else {
        ciphertext = await encrypt(peerId!, payload);
      }

      await insertMessage({ ...localMsg, ciphertext });
      wsManager.send({
        type: 'send',
        msgId,
        ...(peerId && { to: peerId }),
        conversationId,
        ciphertext,
        mediaRef: attachment.ref,
        ...(senderKeyIndex !== undefined && { senderKeyIndex }),
      });
    } catch {
      setMessages((prev) => prev.map((m) => m.id === msgId ? { ...m, status: 'failed' as const } : m));
    }
  }, [conversationId, peerId, myId, isGroup, encrypt, encryptGroup]);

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
  function handleReply() { setReplyTo(menuMsg); setMenuMsg(null); }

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
      senderName={isGroup && item.senderId !== myId ? (memberNames[item.senderId] ?? item.senderId.slice(0, 8)) : undefined}
      colors={colors}
      onLongPress={() => openMenu(item)}
    />
  ), [myId, colors, isGroup, memberNames]);

  const headerTitle = useMemo(() => {
    const base = paramName ?? (isGroup ? 'Группа' : 'Чат');
    if (disappearingTimer) {
      const opt = TIMER_OPTIONS.find((o) => o.value === disappearingTimer);
      return `${base} · ⏱ ${opt?.label ?? ''}`;
    }
    return base;
  }, [paramName, disappearingTimer, isGroup]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text variant="label" color={colors.accent}>‹</Text>
        </Pressable>
        <Pressable style={styles.headerCenter} onPress={() => setShowTimerModal(true)}>
          <Text variant="label" color={colors.text} numberOfLines={1}>{headerTitle}</Text>
          {peerTyping && !isGroup && (
            <Text variant="caption" color={colors.textSecondary}>печатает…</Text>
          )}
          {isGroup && conversationId && (
            <Text variant="caption" color={colors.textSecondary}>
              {Object.keys(memberNames).length} участников
            </Text>
          )}
        </Pressable>
        {isGroup && conversationId ? (
          <Pressable
            style={styles.actionBtn}
            onPress={() => router.push({ pathname: '/(app)/group-info', params: { groupId: conversationId, name: paramName } })}
          >
            <Text variant="caption" color={colors.textSecondary}>ℹ</Text>
          </Pressable>
        ) : (
          <View style={styles.headerRight}>
            <Pressable
              style={styles.actionBtn}
              disabled={callStatus !== 'idle'}
              onPress={() => {
                if (peerId && conversationId && paramName) {
                  void startCall(peerId, paramName, conversationId);
                  router.push('/(app)/call');
                }
              }}
            >
              <Text variant="caption" color={callStatus === 'idle' ? colors.accent : colors.textSecondary}>📞</Text>
            </Pressable>
            <Pressable
              style={styles.actionBtn}
              onPress={() => router.push({ pathname: '/(app)/safety-numbers', params: { peerId, peerName: paramName } })}
            >
              <Text variant="caption" color={colors.textSecondary}>🔒</Text>
            </Pressable>
          </View>
        )}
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
                    {isGroup
                      ? 'Группа создана. Начните переписку — она зашифрована Sender Keys.'
                      : 'Начните переписку — она будет зашифрована на вашем устройстве.'}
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
            {menuMsg?.senderId === myId && !isGroup && (
              <MenuItem label="Редактировать" onPress={handleEdit} colors={colors} />
            )}
            {menuMsg?.senderId === myId && !isGroup && (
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
  const match = msg.plaintext.match(/^\[(image|video|audio|document)\] (.+)$/);
  if (!match) return null;
  return {
    ref: msg.mediaRef,
    key: '',
    iv: '',
    type: match[1] as MediaAttachment['type'],
    mimeType: 'application/octet-stream',
    name: match[2],
    size: 0,
  };
}

function MessageRow({
  msg, isMine, senderName, colors, onLongPress,
}: {
  msg: LocalMessage;
  isMine: boolean;
  senderName?: string;
  colors: typeof Colors.light;
  onLongPress: () => void;
}) {
  const time = new Date(msg.timestamp).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  const text = msg.plaintext ?? '🔒 зашифровано';
  const media = parseMediaFromPlaintext(msg);

  const content = (
    <View style={isMine ? styles.msgMine : styles.msgTheirs}>
      {senderName && (
        <Text variant="caption" color={colors.accent} style={{ marginBottom: 2 }}>
          {senderName}
        </Text>
      )}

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
  actionBtn: { paddingHorizontal: 8, paddingVertical: 4, minWidth: 32, alignItems: 'flex-end' },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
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
