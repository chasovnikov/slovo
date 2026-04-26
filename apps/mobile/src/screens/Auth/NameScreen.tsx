import React, { useState } from 'react';
import { View, StyleSheet, SafeAreaView, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Button, Input } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../store/auth';

export default function NameScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const updateProfile = useAuthStore((s) => s.updateProfile);

  async function handleContinue() {
    setLoading(true);
    try {
      await updateProfile({ displayName: name.trim() });
      router.push('/auth/username');
    } catch {
      // Non-critical — user can update later in settings
      router.push('/auth/username');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.kav} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.container}>
          <View style={styles.header}>
            <Text variant="heading" color={colors.text}>Как вас зовут?</Text>
            <Text variant="body" color={colors.textSecondary}>
              Это имя увидят ваши собеседники.
            </Text>
          </View>
          <Input
            label="Имя"
            placeholder="Ваше имя"
            value={name}
            onChangeText={setName}
            textContentType="name"
            autoCapitalize="words"
            autoFocus
            scheme={scheme}
          />
          <Button
            label="Продолжить"
            variant="primary"
            scheme={scheme}
            loading={loading}
            disabled={!name.trim()}
            onPress={handleContinue}
          />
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
});
