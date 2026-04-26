import React from 'react';
import { View, FlatList, Pressable, StyleSheet, SafeAreaView } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Avatar } from '@slovo/ui';
import { Spacing } from '@slovo/ui';
import { useTheme } from '../../theme';

// Placeholder shape — replaced with real data in Step 5
interface ChatPreview {
  id: string;
  name: string;
  avatarUrl?: string;
  lastMessage: string;
  timestamp: string;
  unread: number;
}

const MOCK_CHATS: ChatPreview[] = [];

export default function ChatsListScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text variant="heading" color={colors.text}>
          Сообщения
        </Text>
        <Pressable
          onPress={() => router.push('/(app)/new-chat')}
          accessibilityLabel="Новый чат"
          style={styles.newChatBtn}
        >
          <Text variant="label" color={colors.accent}>
            Написать
          </Text>
        </Pressable>
      </View>

      <FlatList
        data={MOCK_CHATS}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ChatRow
            chat={item}
            colors={colors}
            scheme={scheme}
            onPress={() => router.push(`/(app)/chat/${item.id}`)}
          />
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text variant="body" color={colors.textSecondary} style={styles.emptyText}>
              Здесь появятся ваши разговоры.
            </Text>
            <Text variant="bodySmall" color={colors.textSecondary} style={styles.emptyText}>
              Нажмите «Написать», чтобы начать.
            </Text>
          </View>
        }
        contentContainerStyle={MOCK_CHATS.length === 0 ? styles.emptyContainer : undefined}
      />
    </SafeAreaView>
  );
}

function ChatRow({
  chat,
  colors,
  scheme,
  onPress,
}: {
  chat: ChatPreview;
  colors: ReturnType<typeof useTheme>['colors'];
  scheme: ReturnType<typeof useTheme>['scheme'];
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.border },
        pressed && { backgroundColor: colors.surface },
      ]}
      onPress={onPress}
    >
      <Avatar name={chat.name} uri={chat.avatarUrl} size="md" scheme={scheme} />
      <View style={styles.rowContent}>
        <View style={styles.rowTop}>
          <Text variant="label" color={colors.text} numberOfLines={1} style={styles.rowName}>
            {chat.name}
          </Text>
          <Text variant="caption" color={colors.textSecondary}>
            {chat.timestamp}
          </Text>
        </View>
        <View style={styles.rowBottom}>
          <Text variant="bodySmall" color={colors.textSecondary} numberOfLines={1} style={styles.rowPreview}>
            {chat.lastMessage}
          </Text>
          {chat.unread > 0 && (
            <View style={[styles.badge, { backgroundColor: colors.accent }]}>
              <Text variant="caption" color="#fff">
                {chat.unread > 99 ? '99+' : chat.unread}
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  newChatBtn: {
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
    gap: Spacing['3'],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowContent: { flex: 1, gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowName: { flex: 1, marginRight: 8 },
  rowBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowPreview: { flex: 1, marginRight: 8 },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  empty: { gap: 8, alignItems: 'center' },
  emptyContainer: { flex: 1, justifyContent: 'center', paddingHorizontal: 32 },
  emptyText: { textAlign: 'center' },
});
