import React, { useEffect } from 'react';
import { View, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Text } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useLockStore } from '../../store/lock';

export default function LockScreen() {
  const { colors } = useTheme();
  const { unlock } = useLockStore();
  const [loading, setLoading] = React.useState(false);

  // Auto-prompt on mount
  useEffect(() => {
    handleUnlock();
  }, []);

  async function handleUnlock() {
    setLoading(true);
    await unlock();
    setLoading(false);
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.content}>
        <Text variant="heading" color={colors.text} style={styles.appName}>Slovo</Text>
        <Text variant="body" color={colors.textSecondary} style={styles.subtitle}>
          Приложение заблокировано
        </Text>

        {loading ? (
          <ActivityIndicator color={colors.accent} style={styles.btn} />
        ) : (
          <Pressable
            style={[styles.btn, { backgroundColor: colors.accent }]}
            onPress={handleUnlock}
          >
            <Text variant="label" color="#fff">Разблокировать 🔒</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { alignItems: 'center', gap: 20, paddingHorizontal: 48 },
  appName: { fontSize: 40, letterSpacing: -1 },
  subtitle: { textAlign: 'center' },
  btn: {
    paddingHorizontal: 32, paddingVertical: 14, borderRadius: 12, marginTop: 8,
  },
});
