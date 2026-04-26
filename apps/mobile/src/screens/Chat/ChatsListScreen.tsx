import React, { useEffect, useState } from 'react';
import { View, FlatList, Pressable, StyleSheet, SafeAreaView } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Avatar } from '@slovo/ui';
import { Spacing } from '@slovo/ui';
import { useTheme } from '../../theme';
import { getConversations, type LocalConversation } from '../../services/db';
import { wsManager } from '../../services/ws';

export default function ChatsListScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const [chats, setChats] = useState<LocalConversation[]>([]);

  useEffect(() => {
    loadChats();
    // Connect WebSocket on mount
    wsManager.connect();

    // Reload on incoming messages
    const off = wsManager.on((msg) => {
      if (msg['type'] === 'deliver') loadChats();
    });
    return () => { off(); };
  }, []);

  async function loadChats() {
    const convs = await getConversations();
    setChats(convs);
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.push('/(app)/settings')} style={styles.settingsBtn}>
          <Text variant="label" color={colors.textSecondary}>⚙</Text>
        </Pressable>
        <Text variant="heading" color={colors.text}>Сообщения</Text>
        <View style={styles.headerActions}>
          <Pressable onPress={() => router.push('/(app)/group-create')} style={styles.headerBtn}>
            <Text variant="caption" color={colors.accent}>Группа</Text>
          </Pressable>
          <Pressable onPress={() => router.push('/(app)/new-chat')} style={styles.headerBtn}>
            <Text variant="label" color={colors.accent}>Написать</Text>
          </Pressable>
        </View>
      </View>

      <FlatList
        data={chats}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ChatRow
            chat={item}
            colors={colors}
            scheme={scheme}
            onPress={() => router.push({
              pathname: '/(app)/chat/[id]',
              params: {
                id: item.id,
                name: item.name ?? '',
                type: item.type,
              },
            })}
          />
        )}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text variant="body" color={colors.textSecondary} style={styles.emptyText}>
              Здесь появятся ваши разговоры.
            </Text>
            <Text variant="bodySmall" color={colors.textSecondary} style={styles.emptyText}>
              Нажмите «Написать», чтобы начать.
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

function ChatRow({
  chat, colors, scheme, onPress,
}: {
  chat: LocalConversation;
  colors: ReturnType<typeof useTheme>['colors'];
  scheme: ReturnType<typeof useTheme>['scheme'];
  onPress: () => void;
}) {
  const time = chat.lastMessageTime
    ? new Date(chat.lastMessageTime).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.border },
        pressed && { backgroundColor: colors.surface },
      ]}
      onPress={onPress}
    >
      <Avatar name={chat.name ?? '?'} size="md" scheme={scheme} />
      <View style={styles.rowContent}>
        <View style={styles.rowTop}>
          <Text variant="label" color={colors.text} numberOfLines={1} style={styles.rowName}>
            {chat.name ?? 'Чат'}
          </Text>
          <Text variant="caption" color={colors.textSecondary}>{time}</Text>
        </View>
        <View style={styles.rowBottom}>
          <Text variant="bodySmall" color={colors.textSecondary} numberOfLines={1} style={styles.rowPreview}>
            {chat.lastMessageText ?? ''}
          </Text>
          {chat.unreadCount > 0 && (
            <View style={[styles.badge, { backgroundColor: colors.accent }]}>
              <Text variant="caption" color="#fff">
                {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
              </Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 24, paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  settingsBtn: { paddingVertical: 4, minWidth: 40 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerBtn: { paddingVertical: 4 },
  row: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 24, paddingVertical: 12,
    gap: Spacing['3'], borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowContent: { flex: 1, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowName: { flex: 1, marginRight: 8 },
  rowBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowPreview: { flex: 1, marginRight: 8 },
  badge: {
    minWidth: 20, height: 20, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6,
  },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingTop: 120, gap: 8 },
  emptyText: { textAlign: 'center', paddingHorizontal: 32 },
});
