import React, { useState } from 'react';
import { View, StyleSheet, SafeAreaView, ScrollView, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Button, Input, Avatar } from '@slovo/ui';
import { Spacing } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../store/auth';

export default function ProfileEditScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { user, updateProfile, setUsername } = useAuthStore();

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [username, setUsernameLocal] = useState(user?.username ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const usernameError =
    username && !/^[a-zA-Z0-9_]{3,32}$/.test(username)
      ? 'Только буквы, цифры и _. От 3 до 32 символов.'
      : undefined;

  async function handleSave() {
    setLoading(true);
    setError(undefined);
    try {
      await updateProfile({ displayName: displayName.trim(), bio: bio.trim() });
      if (username !== (user?.username ?? '')) {
        await setUsername(username.toLowerCase() || null);
      }
      router.back();
    } catch {
      setError('Не удалось сохранить. Попробуйте позже.');
    } finally {
      setLoading(false);
    }
  }

  if (!user) return null;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()}>
          <Text variant="label" color={colors.accent}>Отмена</Text>
        </Pressable>
        <Text variant="subheading" color={colors.text}>Профиль</Text>
        <Button label="Сохранить" variant="ghost" scheme={scheme} loading={loading} onPress={handleSave} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.avatarSection}>
          <Avatar
            name={user.displayName || '?'}
            uri={user.avatarUrl ?? undefined}
            size="xl"
            scheme={scheme}
          />
          <Text variant="label" color={colors.accent} style={{ marginTop: Spacing['2'] }}>
            Изменить фото
          </Text>
        </View>

        <View style={styles.form}>
          <Input
            label="Имя"
            value={displayName}
            onChangeText={setDisplayName}
            autoCapitalize="words"
            scheme={scheme}
            maxLength={64}
          />
          <Input
            label="@username"
            value={username}
            onChangeText={(t) => setUsernameLocal(t.toLowerCase())}
            autoCapitalize="none"
            autoCorrect={false}
            scheme={scheme}
            error={usernameError}
            hint="Оставьте пустым, чтобы убрать username."
          />
          <Input
            label="О себе"
            value={bio}
            onChangeText={setBio}
            multiline
            numberOfLines={3}
            scheme={scheme}
            maxLength={70}
            hint={`${bio.length}/70`}
          />
          {error && <Text variant="bodySmall" color={colors.destructive}>{error}</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scroll: { paddingBottom: 48 },
  avatarSection: { alignItems: 'center', paddingVertical: 32 },
  form: { paddingHorizontal: 24, gap: 20 },
});
