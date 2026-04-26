import React, { useState } from 'react';
import { View, StyleSheet, SafeAreaView, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Button, Input } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../store/auth';
import { ApiError } from '../../services/api';

export default function UsernameScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const setUsername_ = useAuthStore((s) => s.setUsername);

  const formatError =
    username && !/^[a-zA-Z0-9_]{3,32}$/.test(username)
      ? 'Только буквы, цифры и _. От 3 до 32 символов.'
      : undefined;

  async function handleContinue(skip = false) {
    if (skip) {
      router.replace('/(app)/chats');
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      await setUsername_(username.toLowerCase());
      router.replace('/(app)/chats');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Этот username уже занят.');
      } else {
        setError('Не удалось сохранить. Попробуйте позже.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.kav} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.container}>
          <View style={styles.header}>
            <Text variant="heading" color={colors.text}>@username</Text>
            <Text variant="body" color={colors.textSecondary}>
              Необязательно. Люди смогут найти вас по нему — только если вы это разрешите.
            </Text>
          </View>
          <Input
            label="Username"
            placeholder="username"
            value={username}
            onChangeText={(t) => { setUsername(t.toLowerCase()); setError(undefined); }}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            error={error ?? formatError}
            scheme={scheme}
            hint="Можно изменить позже в настройках."
          />
          <View style={styles.actions}>
            <Button
              label="Продолжить"
              variant="primary"
              scheme={scheme}
              loading={loading}
              disabled={!username || !!formatError}
              onPress={() => handleContinue(false)}
            />
            <Button
              label="Пропустить"
              variant="ghost"
              scheme={scheme}
              onPress={() => handleContinue(true)}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  kav: { flex: 1 },
  container: { flex: 1, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 32, gap: 24 },
  header: { gap: 8 },
  actions: { gap: 8 },
});
