import React from 'react';
import { View, StyleSheet, SafeAreaView } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Button } from '@slovo/ui';
import { useTheme } from '../../theme';

export default function WelcomeScreen() {
  const router = useRouter();
  const { colors } = useTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={styles.container}>
        <View style={styles.content}>
          <Text variant="heading" color={colors.text} style={styles.wordmark}>
            Slovo
          </Text>

          <View style={styles.body}>
            <Text variant="subheading" color={colors.text} style={styles.tagline}>
              Здесь только разговоры. С теми, кто вам важен.
            </Text>
            <Text variant="body" color={colors.textSecondary} style={styles.description}>
              Без каналов, без лент, без алгоритмов — только люди, которых вы выбрали сами.
            </Text>
          </View>
        </View>

        <Button
          label="Продолжить"
          variant="primary"
          scheme={colors === useTheme().colors ? 'light' : 'dark'}
          onPress={() => router.push('/auth/phone')}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  container: {
    flex: 1,
    paddingHorizontal: 24,
    paddingBottom: 32,
    justifyContent: 'space-between',
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    gap: 48,
  },
  wordmark: {
    fontSize: 48,
    letterSpacing: -1,
  },
  body: {
    gap: 12,
  },
  tagline: {
    lineHeight: 28,
  },
  description: {
    lineHeight: 24,
  },
});
