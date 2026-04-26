import React, { useState } from 'react';
import { View, StyleSheet, SafeAreaView, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Button, Input } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../store/auth';
import { ApiError } from '../../services/api';

export default function PhoneScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const sendCode = useAuthStore((s) => s.sendCode);

  async function handleSubmit() {
    const normalized = phone.replace(/\D/g, '');
    if (normalized.length < 10) {
      setError('Введите корректный номер телефона');
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      await sendCode(normalized);
      router.push({ pathname: '/auth/code', params: { phone: normalized } });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError('Слишком много попыток. Подождите и попробуйте снова.');
      } else {
        setError('Не удалось отправить код. Проверьте соединение.');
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
            <Text variant="heading" color={colors.text}>Ваш номер</Text>
            <Text variant="body" color={colors.textSecondary} style={styles.subtitle}>
              Мы отправим вам код для входа.
            </Text>
          </View>
          <Input
            label="Номер телефона"
            placeholder="+7 900 000 00 00"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoFocus
            error={error}
            scheme={scheme}
            onSubmitEditing={handleSubmit}
          />
          <Button
            label="Получить код"
            variant="primary"
            scheme={scheme}
            loading={loading}
            disabled={!phone.trim()}
            onPress={handleSubmit}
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
  subtitle: { lineHeight: 22 },
});
