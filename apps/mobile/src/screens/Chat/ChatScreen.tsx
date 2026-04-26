import React, { useState, useCallback } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  SafeAreaView,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Text } from '@slovo/ui';
import { Typography, Spacing, MessageBarHeight } from '@slovo/ui';
import { useTheme } from '../../theme';

// Placeholder — replaced with real Signal-encrypted messages in Step 5
interface LocalMessage {
  id: string;
  text: string;
  isMine: boolean;
  timestamp: string;
  status: 'sent' | 'delivered' | 'read';
  editedAt?: string;
}

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, scheme } = useTheme();
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [draft, setDraft] = useState('');

  function sendMessage() {
    const text = draft.trim();
    if (!text) return;

    // TODO (Step 5): encrypt via Signal and send over WebSocket
    const msg: LocalMessage = {
      id: Math.random().toString(36).slice(2),
      text,
      isMine: true,
      timestamp: new Date().toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }),
      status: 'sent',
    };
    setMessages((prev) => [msg, ...prev]);
    setDraft('');
  }

  const renderMessage = useCallback(
    ({ item }: { item: LocalMessage }) => (
      <MessageBubble message={item} colors={colors} />
    ),
    [colors],
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={90}
      >
        <FlatList
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          inverted
          contentContainerStyle={styles.messageList}
        />

        <View style={[styles.inputBar, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
          <TextInput
            style={[
              styles.textInput,
              {
                color: colors.text,
                backgroundColor: colors.surface,
                fontFamily: Typography.family.base,
                fontSize: Typography.size.base,
              },
            ]}
            placeholder="Сообщение"
            placeholderTextColor={colors.textSecondary}
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={4096}
          />
          <Pressable
            style={[styles.sendBtn, { backgroundColor: draft.trim() ? colors.accent : colors.surface }]}
            onPress={sendMessage}
            disabled={!draft.trim()}
            accessibilityLabel="Отправить"
          >
            <Text variant="label" color={draft.trim() ? '#fff' : colors.textSecondary}>
              →
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function MessageBubble({
  message,
  colors,
}: {
  message: LocalMessage;
  colors: ReturnType<typeof useTheme>['colors'];
}) {
  if (message.isMine) {
    // Outgoing: right-aligned, no background — just text + time
    return (
      <View style={[styles.msgRow, styles.msgRowMine]}>
        <View style={styles.msgMine}>
          <Text variant="body" color={colors.text}>
            {message.text}
          </Text>
          <View style={styles.metaRow}>
            {message.editedAt && (
              <Text variant="caption" color={colors.textSecondary}>
                изменено{'  '}
              </Text>
            )}
            <Text variant="caption" color={colors.textSecondary}>
              {message.timestamp}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  // Incoming: left-aligned with accent bar
  return (
    <View style={[styles.msgRow, styles.msgRowTheirs]}>
      <View style={[styles.accentBar, { backgroundColor: colors.accent }]} />
      <View style={styles.msgTheirs}>
        <Text variant="body" color={colors.text}>
          {message.text}
        </Text>
        <Text variant="caption" color={colors.textSecondary} style={styles.metaRight}>
          {message.timestamp}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  kav: { flex: 1 },
  messageList: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 4,
  },
  msgRow: {
    flexDirection: 'row',
    marginVertical: 2,
  },
  msgRowMine: {
    justifyContent: 'flex-end',
  },
  msgRowTheirs: {
    justifyContent: 'flex-start',
    alignItems: 'flex-start',
    gap: 8,
  },
  msgMine: {
    maxWidth: '80%',
    alignItems: 'flex-end',
    gap: 2,
  },
  msgTheirs: {
    maxWidth: '80%',
    gap: 2,
  },
  accentBar: {
    width: MessageBarHeight,
    borderRadius: 2,
    alignSelf: 'stretch',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaRight: {
    alignSelf: 'flex-end',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  textInput: {
    flex: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    maxHeight: 120,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
