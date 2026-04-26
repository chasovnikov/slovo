import React, { useState, useRef } from 'react';
import {
  View,
  StyleSheet,
  SafeAreaView,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Text, Button } from '@slovo/ui';
import { Colors, Typography, Spacing, Radius } from '@slovo/ui';
import { useTheme } from '../../theme';

const CODE_LENGTH = 6;

export default function CodeScreen() {
  const router = useRouter();
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { colors, scheme } = useTheme();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const inputRef = useRef<TextInput>(null);

  const displayPhone = phone
    ? `+${phone.slice(0, 1)} ${phone.slice(1, 4)} ${phone.slice(4, 7)} ${phone.slice(7, 9)} ${phone.slice(9)}`
    : '';

  async function handleVerify(codeValue: string) {
    if (codeValue.length < CODE_LENGTH) return;

    setLoading(true);
    setError(undefined);

    try {
      // TODO (Step 1): call POST /api/v1/auth/phone/verify
      // const result = await api.verifyCode(phone, codeValue);
      // if new user → push to /auth/name
      // if existing → push to /(app)/chats
      router.replace('/auth/name');
    } catch {
      setError('Неверный код. Попробуйте ещё раз.');
      setCode('');
    } finally {
      setLoading(false);
    }
  }

  function handleCodeChange(text: string) {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    if (digits.length === CODE_LENGTH) {
      handleVerify(digits);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.container}>
          <View style={styles.header}>
            <Text variant="heading" color={colors.text}>
              Введите код
            </Text>
            <Text variant="body" color={colors.textSecondary}>
              Мы отправили 6-значный код на номер {displayPhone}
            </Text>
          </View>

          {/* Code digit display */}
          <Pressable onPress={() => inputRef.current?.focus()} style={styles.codeRow}>
            {Array.from({ length: CODE_LENGTH }).map((_, i) => (
              <View
                key={i}
                style={[
                  styles.codeCell,
                  {
                    borderColor: i === code.length ? colors.accent : colors.border,
                    backgroundColor: colors.surface,
                  },
                ]}
              >
                <Text
                  style={{
                    fontFamily: Typography.family.base,
                    fontSize: 24,
                    fontWeight: Typography.weight.semibold,
                    color: colors.text,
                  }}
                >
                  {code[i] ?? ''}
                </Text>
              </View>
            ))}
          </Pressable>

          {/* Hidden actual input — gets auto-filled from SMS on iOS/Android */}
          <TextInput
            ref={inputRef}
            value={code}
            onChangeText={handleCodeChange}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            maxLength={CODE_LENGTH}
            style={styles.hiddenInput}
            autoFocus
          />

          {error && (
            <Text variant="bodySmall" color={colors.destructive}>
              {error}
            </Text>
          )}

          <Button
            label="Подтвердить"
            variant="primary"
            scheme={scheme}
            loading={loading}
            disabled={code.length < CODE_LENGTH}
            onPress={() => handleVerify(code)}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  kav: { flex: 1 },
  container: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 32,
    gap: 24,
  },
  header: { gap: 8 },
  codeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  codeCell: {
    flex: 1,
    height: 56,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    height: 0,
    width: 0,
  },
});
