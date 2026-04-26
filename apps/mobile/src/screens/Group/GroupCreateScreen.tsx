import React, { useState, useCallback } from 'react';
import {
  View, FlatList, StyleSheet, SafeAreaView, TextInput, Pressable, ActivityIndicator, Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Text, Avatar } from '@slovo/ui';
import { Spacing } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../store/auth';
import { useSignalStore } from '../../store/signal';
import { users as usersApi, conversations as convsApi } from '../../services/api';
import { saveGroupMembers, upsertConversation } from '../../services/db';

interface FoundUser {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
}

export default function GroupCreateScreen() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { user } = useAuthStore();
  const { distributeSenderKey } = useSignalStore();

  const [query, setQuery] = useState('');
  const [searchResult, setSearchResult] = useState<FoundUser | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | undefined>();
  const [selected, setSelected] = useState<FoundUser[]>([]);
  const [groupName, setGroupName] = useState('');
  const [creating, setCreating] = useState(false);

  const handleSearch = useCallback(async () => {
    const q = query.trim().replace(/^@/, '');
    if (!q) return;
    setSearching(true);
    setSearchError(undefined);
    setSearchResult(null);
    try {
      const found = await usersApi.search(q);
      if (found.id === user?.id) {
        setSearchError('Это вы');
      } else if (selected.some((s) => s.id === found.id)) {
        setSearchError('Уже добавлен');
      } else {
        setSearchResult(found);
      }
    } catch {
      setSearchError('Не найден');
    } finally {
      setSearching(false);
    }
  }, [query, selected, user?.id]);

  function addUser(u: FoundUser) {
    if (selected.length >= 7) {
      Alert.alert('Максимум 7 участников в дополнение к вам');
      return;
    }
    setSelected((prev) => [...prev, u]);
    setSearchResult(null);
    setQuery('');
  }

  function removeUser(id: string) {
    setSelected((prev) => prev.filter((u) => u.id !== id));
  }

  const handleCreate = useCallback(async () => {
    const name = groupName.trim();
    if (!name) { Alert.alert('Введите название группы'); return; }
    if (selected.length === 0) { Alert.alert('Добавьте хотя бы одного участника'); return; }
    if (!user) return;

    setCreating(true);
    try {
      const { conversationId } = await convsApi.createGroup(name, selected.map((s) => s.id));

      // Cache members locally
      const allMembers = [
        { userId: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl ?? null },
        ...selected.map((s) => ({ userId: s.id, displayName: s.displayName, avatarUrl: s.avatarUrl })),
      ];
      await saveGroupMembers(conversationId, allMembers);
      await upsertConversation({
        id: conversationId,
        type: 'group',
        name,
        avatarUrl: null,
        lastMessageText: null,
        lastMessageTime: null,
        unreadCount: 0,
        updatedAt: Date.now(),
      });

      // Distribute sender key to all members (best-effort)
      const memberIds = selected.map((s) => s.id);
      await distributeSenderKey(conversationId, user.id, memberIds);

      router.replace({ pathname: '/(app)/chat/[id]', params: { id: conversationId, name, type: 'group' } });
    } catch {
      Alert.alert('Ошибка', 'Не удалось создать группу. Попробуйте позже.');
    } finally {
      setCreating(false);
    }
  }, [groupName, selected, user, distributeSenderKey, router]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text variant="label" color={colors.accent}>‹</Text>
        </Pressable>
        <Text variant="label" color={colors.text}>Новая группа</Text>
        <Pressable
          onPress={handleCreate}
          disabled={creating || !groupName.trim() || selected.length === 0}
          style={styles.createBtn}
        >
          {creating
            ? <ActivityIndicator size="small" color={colors.accent} />
            : <Text variant="label" color={groupName.trim() && selected.length > 0 ? colors.accent : colors.textSecondary}>Создать</Text>
          }
        </Pressable>
      </View>

      <View style={[styles.nameRow, { borderBottomColor: colors.border }]}>
        <TextInput
          style={[styles.nameInput, { color: colors.text, fontFamily: 'System', fontSize: 16 }]}
          placeholder="Название группы"
          placeholderTextColor={colors.textSecondary}
          value={groupName}
          onChangeText={setGroupName}
          maxLength={64}
          returnKeyType="done"
        />
      </View>

      {/* Selected members */}
      {selected.length > 0 && (
        <View style={[styles.selectedRow, { borderBottomColor: colors.border }]}>
          <FlatList
            horizontal
            data={selected}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <Pressable onPress={() => removeUser(item.id)} style={styles.chip}>
                <Avatar
                  name={item.displayName}
                  uri={item.avatarUrl ?? undefined}
                  size="sm"
                  scheme={scheme}
                />
                <Text variant="caption" color={colors.text} numberOfLines={1} style={styles.chipName}>
                  {item.displayName.split(' ')[0]}
                </Text>
                <View style={[styles.chipRemove, { backgroundColor: colors.destructive }]}>
                  <Text variant="caption" color="#fff">✕</Text>
                </View>
              </Pressable>
            )}
            contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}
            showsHorizontalScrollIndicator={false}
          />
        </View>
      )}

      {/* Search */}
      <View style={[styles.searchRow, { borderBottomColor: colors.border }]}>
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          placeholder="@username для добавления"
          placeholderTextColor={colors.textSecondary}
          value={query}
          onChangeText={(t) => { setQuery(t); setSearchError(undefined); setSearchResult(null); }}
          onSubmitEditing={handleSearch}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        <Pressable onPress={handleSearch} style={[styles.searchBtn, { backgroundColor: colors.accent }]}>
          {searching
            ? <ActivityIndicator size="small" color="#fff" />
            : <Text variant="caption" color="#fff">Найти</Text>
          }
        </Pressable>
      </View>

      {searchError && (
        <View style={styles.feedback}>
          <Text variant="bodySmall" color={colors.destructive}>{searchError}</Text>
        </View>
      )}

      {searchResult && (
        <Pressable
          style={[styles.resultRow, { borderBottomColor: colors.border }]}
          onPress={() => addUser(searchResult)}
        >
          <Avatar name={searchResult.displayName} uri={searchResult.avatarUrl ?? undefined} size="md" scheme={scheme} />
          <View style={styles.resultInfo}>
            <Text variant="label" color={colors.text}>{searchResult.displayName}</Text>
            <Text variant="caption" color={colors.textSecondary}>@{searchResult.username}</Text>
          </View>
          <Text variant="label" color={colors.accent}>＋</Text>
        </Pressable>
      )}

      <View style={styles.hint}>
        <Text variant="bodySmall" color={colors.textSecondary}>
          {selected.length > 0
            ? `${selected.length} из 7 участников добавлено`
            : 'Найдите участников по @username'}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { paddingHorizontal: 8, paddingVertical: 4, minWidth: 32 },
  createBtn: { paddingHorizontal: 8, paddingVertical: 4, minWidth: 64, alignItems: 'flex-end' },
  nameRow: { paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  nameInput: { fontSize: 16 },
  selectedRow: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  chip: { alignItems: 'center', gap: 4, position: 'relative', minWidth: 60 },
  chipName: { maxWidth: 60 },
  chipRemove: {
    position: 'absolute', top: 0, right: 0, width: 16, height: 16,
    borderRadius: 8, alignItems: 'center', justifyContent: 'center',
  },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: 15 },
  searchBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  resultRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  resultInfo: { flex: 1, gap: 2 },
  feedback: { paddingHorizontal: 16, paddingVertical: 8 },
  hint: { paddingHorizontal: 16, paddingVertical: 16 },
});
