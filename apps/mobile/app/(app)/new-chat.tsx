import React, { useState } from 'react';
import { View, StyleSheet, SafeAreaView } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Button, Input } from '@slovo/ui';
import { useTheme } from '../../src/theme';
import { users as usersApi } from '../../src/services/api';
import { ApiError } from '../../src/services/api';

export default function NewChatScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  async function handleSearch() {
    if (!username.trim()) return;
    setLoading(true);
    setError(undefined);
    try {
      const user = await usersApi.search(username.trim());
      // Navigate to chat — conversation creation happens on first message (Step 5)
      router.push({ pathname: '/(app)/chat/[id]', params: { id: user.id, name: user.displayName } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setError('Пользователь не найден или не разрешил поиск.');
      } else {
        setError('Ошибка поиска. Попробуйте позже.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text variant="heading" color={colors.text}>Новый чат</Text>
          <Text variant="body" color={colors.textSecondary}>
            Введите @username человека, которому хотите написать.
          </Text>
        </View>
        <Input
          label="@username"
          placeholder="username"
          value={username}
          onChangeText={(t) => { setUsername(t.toLowerCase()); setError(undefined); }}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          scheme={scheme}
          error={error}
        />
        <Button
          label="Найти"
          variant="primary"
          scheme={scheme}
          loading={loading}
          disabled={!username.trim()}
          onPress={handleSearch}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, paddingHorizontal: 24, paddingTop: 24, gap: 24 },
  header: { gap: 8 },
});
