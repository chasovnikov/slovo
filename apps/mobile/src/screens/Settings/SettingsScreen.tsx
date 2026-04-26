import React, { useState } from 'react';
import {
  View, ScrollView, Pressable, Switch, StyleSheet, SafeAreaView, Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Avatar } from '@slovo/ui';
import { Spacing, Colors } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../store/auth';
import { useLockStore } from '../../store/lock';
import { users as usersApi } from '../../services/api';

type PrivacyLevel = 'everyone' | 'contacts' | 'nobody';

const PRIVACY_LABELS: Record<PrivacyLevel, string> = {
  everyone: 'Все',
  contacts: 'Контакты',
  nobody: 'Никто',
};

export default function SettingsScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { user, logout } = useAuthStore();
  const { enabled: biometricEnabled, supported: biometricSupported, setEnabled: setBiometricEnabled } = useLockStore();

  const [searchable, setSearchable] = useState(false);
  const [lastSeen, setLastSeen] = useState<PrivacyLevel>('contacts');

  async function handleLogout() {
    Alert.alert('Выйти', 'Вы уверены, что хотите выйти из аккаунта?', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Выйти',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/auth/welcome');
        },
      },
    ]);
  }

  async function handleDeleteAccount() {
    Alert.alert(
      'Удалить аккаунт',
      'Это действие необратимо. Все ваши данные будут удалены с сервера.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            await usersApi.deleteAccount();
            await logout();
            router.replace('/auth/welcome');
          },
        },
      ],
    );
  }

  async function toggleSearchable(val: boolean) {
    setSearchable(val);
    await usersApi.updatePrivacy({ searchByUsername: val });
  }

  if (!user) return null;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text variant="heading" color={colors.text}>Настройки</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Profile */}
        <Pressable
          style={[styles.profileRow, { backgroundColor: colors.surface }]}
          onPress={() => router.push('/(app)/profile')}
        >
          <Avatar name={user.displayName || '?'} uri={user.avatarUrl ?? undefined} size="lg" scheme={scheme} />
          <View style={styles.profileInfo}>
            <Text variant="subheading" color={colors.text}>
              {user.displayName || 'Задайте имя'}
            </Text>
            {user.username && (
              <Text variant="bodySmall" color={colors.accent}>@{user.username}</Text>
            )}
            {user.bio && (
              <Text variant="bodySmall" color={colors.textSecondary} numberOfLines={2}>{user.bio}</Text>
            )}
          </View>
        </Pressable>

        <SectionHeader title="Приватность" colors={colors} />

        <SettingRow colors={colors}>
          <Text variant="body" color={colors.text}>Находить по @username</Text>
          <Switch
            value={searchable}
            onValueChange={toggleSearchable}
            trackColor={{ true: colors.accent }}
          />
        </SettingRow>

        <SettingRow colors={colors} onPress={() => {}}>
          <Text variant="body" color={colors.text}>Последний раз онлайн</Text>
          <Text variant="bodySmall" color={colors.textSecondary}>{PRIVACY_LABELS[lastSeen]}</Text>
        </SettingRow>

        <SectionHeader title="Безопасность" colors={colors} />

        {biometricSupported && (
          <SettingRow colors={colors}>
            <Text variant="body" color={colors.text}>Блокировка по биометрии</Text>
            <Switch
              value={biometricEnabled}
              onValueChange={(v) => void setBiometricEnabled(v)}
              trackColor={{ true: colors.accent }}
            />
          </SettingRow>
        )}

        <SectionHeader title="Аккаунт" colors={colors} />

        <SettingRow colors={colors} onPress={handleLogout}>
          <Text variant="body" color={colors.accent}>Выйти</Text>
        </SettingRow>

        <SettingRow colors={colors} onPress={handleDeleteAccount} last>
          <Text variant="body" color={colors.destructive}>Удалить аккаунт</Text>
        </SettingRow>
      </ScrollView>
    </SafeAreaView>
  );
}

function SectionHeader({ title, colors }: { title: string; colors: typeof Colors.light }) {
  return (
    <View style={styles.sectionHeader}>
      <Text variant="label" color={colors.textSecondary}>{title.toUpperCase()}</Text>
    </View>
  );
}

function SettingRow({
  children, colors, onPress, last,
}: {
  children: React.ReactNode;
  colors: typeof Colors.light;
  onPress?: () => void;
  last?: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed && onPress ? colors.surface : colors.background },
        { borderBottomColor: last ? 'transparent' : colors.border },
      ]}
      onPress={onPress}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: 24, paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scroll: { paddingBottom: 48 },
  profileRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 24, paddingVertical: 16,
    gap: Spacing['4'], marginBottom: 8,
  },
  profileInfo: { flex: 1, gap: 2 },
  sectionHeader: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 8 },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 24, paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
