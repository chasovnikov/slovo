import React, { useEffect, useState } from 'react';
import { View, StyleSheet, SafeAreaView, ScrollView, Pressable } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Text } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useSignalStore } from '../../store/signal';

export default function SafetyNumbersScreen() {
  const router = useRouter();
  const { peerId, peerName } = useLocalSearchParams<{ peerId: string; peerName: string }>();
  const { colors } = useTheme();
  const { safetyNumbers } = useSignalStore();

  const [numbers, setNumbers] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!peerId) return;
    safetyNumbers(peerId)
      .then(setNumbers)
      .catch(() => setError('Сначала отправьте или получите сообщение от этого контакта.'));
  }, [peerId]);

  // Format as 12 groups of 5 digits in a 4×3 grid
  const groups = numbers
    ? numbers.split(' ').map((g, i) => ({ key: i, value: g }))
    : [];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()}>
          <Text variant="label" color={colors.accent}>Назад</Text>
        </Pressable>
        <Text variant="subheading" color={colors.text}>Коды безопасности</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text variant="bodySmall" color={colors.textSecondary} style={styles.desc}>
          Убедитесь, что коды совпадают с экраном {peerName ?? 'собеседника'}, чтобы подтвердить защищённость переписки.
        </Text>

        {error && (
          <Text variant="bodySmall" color={colors.destructive} style={styles.desc}>
            {error}
          </Text>
        )}

        {groups.length > 0 && (
          <View style={styles.grid}>
            {groups.map(({ key, value }) => (
              <View key={key} style={[styles.cell, { backgroundColor: colors.surface }]}>
                <Text variant="heading" color={colors.text} style={styles.digit}>
                  {value}
                </Text>
              </View>
            ))}
          </View>
        )}

        {!numbers && !error && (
          <Text variant="bodySmall" color={colors.textSecondary} style={styles.desc}>
            Загрузка…
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scroll: { padding: 24, gap: 24 },
  desc: { textAlign: 'center', lineHeight: 20 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },
  cell: {
    width: '28%',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  digit: { letterSpacing: 2, fontSize: 20 },
});
