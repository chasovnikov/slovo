import React, { useState, useEffect, useCallback } from 'react';
import {
  View, FlatList, StyleSheet, SafeAreaView, TextInput, Pressable, Alert, ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Text, Avatar } from '@slovo/ui';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../store/auth';
import { useSignalStore } from '../../store/signal';
import { users as usersApi, conversations as convsApi, type ConversationDetails } from '../../services/api';
import { saveGroupMembers, getGroupMembers, deleteSenderKey } from '../../services/db';

export default function GroupInfoScreen() {
  const { groupId, name: initialName } = useLocalSearchParams<{ groupId: string; name: string }>();
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { user } = useAuthStore();
  const { distributeSenderKey } = useSignalStore();

  const [conv, setConv] = useState<ConversationDetails | null>(null);
  const [editName, setEditName] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [addResult, setAddResult] = useState<{ id: string; displayName: string; username: string; avatarUrl: string | null } | null>(null);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const myId = user?.id ?? '';
  const isCreator = conv?.createdBy === myId;

  useEffect(() => {
    if (!groupId) return;
    (async () => {
      try {
        const details = await convsApi.get(groupId);
        setConv(details);
        setEditName(details.name ?? '');
        await saveGroupMembers(groupId, details.members.map((m) => ({
          userId: m.id, displayName: m.displayName, avatarUrl: m.avatarUrl,
        })));
      } catch {
        // Fallback to local cache
        const cached = await getGroupMembers(groupId);
        if (cached.length > 0) {
          setConv({
            id: groupId, type: 'group', name: initialName ?? null,
            avatarUrl: null, createdBy: '', disappearingTimer: null,
            members: cached.map((m) => ({ id: m.userId, displayName: m.displayName, username: '', avatarUrl: m.avatarUrl })),
          });
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [groupId, initialName]);

  const handleSaveName = useCallback(async () => {
    if (!groupId || !editName.trim()) return;
    setSaving(true);
    try {
      await convsApi.updateInfo(groupId, editName.trim());
      setConv((prev) => prev ? { ...prev, name: editName.trim() } : prev);
      setEditingName(false);
    } catch {
      Alert.alert('Ошибка', 'Не удалось сохранить название.');
    } finally {
      setSaving(false);
    }
  }, [groupId, editName]);

  const handleSearchAdd = useCallback(async () => {
    const q = addQuery.trim().replace(/^@/, '');
    if (!q) return;
    setSearching(true);
    setAddResult(null);
    try {
      const found = await usersApi.search(q);
      if (conv?.members.some((m) => m.id === found.id)) {
        Alert.alert('Уже участник группы');
      } else {
        setAddResult(found);
      }
    } catch {
      Alert.alert('Пользователь не найден');
    } finally {
      setSearching(false);
    }
  }, [addQuery, conv?.members]);

  const handleAddMember = useCallback(async () => {
    if (!addResult || !groupId || !user) return;
    setSaving(true);
    try {
      await convsApi.addMember(groupId, addResult.id);
      const newMember = { id: addResult.id, displayName: addResult.displayName, username: addResult.username, avatarUrl: addResult.avatarUrl };
      setConv((prev) => prev ? { ...prev, members: [...prev.members, newMember] } : prev);
      setAddResult(null);
      setAddQuery('');
      // Distribute our sender key to the new member
      await distributeSenderKey(groupId, user.id, [addResult.id]);
    } catch {
      Alert.alert('Ошибка', 'Не удалось добавить участника.');
    } finally {
      setSaving(false);
    }
  }, [addResult, groupId, user, distributeSenderKey]);

  const handleRemoveMember = useCallback((memberId: string, memberName: string) => {
    if (!groupId) return;
    Alert.alert('Удалить участника', `Удалить ${memberName} из группы?`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          try {
            await convsApi.removeMember(groupId, memberId);
            setConv((prev) => prev ? { ...prev, members: prev.members.filter((m) => m.id !== memberId) } : prev);
            await deleteSenderKey(groupId, memberId);
          } catch {
            Alert.alert('Ошибка', 'Не удалось удалить участника.');
          }
        },
      },
    ]);
  }, [groupId]);

  const handleLeave = useCallback(() => {
    if (!groupId || !myId) return;
    Alert.alert('Покинуть группу', 'Вы уверены? Вы потеряете доступ к переписке.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Покинуть',
        style: 'destructive',
        onPress: async () => {
          try {
            await convsApi.removeMember(groupId, myId);
            router.replace('/(app)/chats');
          } catch {
            Alert.alert('Ошибка', 'Не удалось покинуть группу.');
          }
        },
      },
    ]);
  }, [groupId, myId, router]);

  if (loading) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <ActivityIndicator style={{ flex: 1 }} color={colors.accent} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text variant="label" color={colors.accent}>‹</Text>
        </Pressable>
        <Text variant="label" color={colors.text}>Информация о группе</Text>
        <View style={styles.backBtn} />
      </View>

      <FlatList
        data={conv?.members ?? []}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          <View>
            {/* Group name */}
            <View style={[styles.section, { borderBottomColor: colors.border }]}>
              <Text variant="caption" color={colors.textSecondary} style={styles.sectionLabel}>НАЗВАНИЕ</Text>
              {isCreator && editingName ? (
                <View style={styles.nameEditRow}>
                  <TextInput
                    style={[styles.nameInput, { color: colors.text }]}
                    value={editName}
                    onChangeText={setEditName}
                    maxLength={64}
                    autoFocus
                  />
                  <Pressable onPress={handleSaveName} disabled={saving}>
                    {saving
                      ? <ActivityIndicator size="small" color={colors.accent} />
                      : <Text variant="label" color={colors.accent}>Сохранить</Text>
                    }
                  </Pressable>
                </View>
              ) : (
                <Pressable onPress={() => isCreator && setEditingName(true)}>
                  <Text variant="body" color={colors.text}>
                    {conv?.name ?? '—'}
                    {isCreator && <Text variant="caption" color={colors.textSecondary}>  изменить</Text>}
                  </Text>
                </Pressable>
              )}
            </View>

            {/* Add member (creator only) */}
            {isCreator && (conv?.members.length ?? 0) < 8 && (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <Text variant="caption" color={colors.textSecondary} style={styles.sectionLabel}>ДОБАВИТЬ УЧАСТНИКА</Text>
                <View style={styles.searchRow}>
                  <TextInput
                    style={[styles.searchInput, { color: colors.text }]}
                    placeholder="@username"
                    placeholderTextColor={colors.textSecondary}
                    value={addQuery}
                    onChangeText={(t) => { setAddQuery(t); setAddResult(null); }}
                    onSubmitEditing={handleSearchAdd}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="search"
                  />
                  <Pressable onPress={handleSearchAdd} style={[styles.searchBtn, { backgroundColor: colors.surface }]}>
                    {searching
                      ? <ActivityIndicator size="small" color={colors.accent} />
                      : <Text variant="caption" color={colors.accent}>Найти</Text>
                    }
                  </Pressable>
                </View>
                {addResult && (
                  <Pressable
                    style={[styles.addResultRow, { borderTopColor: colors.border }]}
                    onPress={handleAddMember}
                  >
                    <Avatar name={addResult.displayName} uri={addResult.avatarUrl ?? undefined} size="sm" scheme={scheme} />
                    <View style={{ flex: 1 }}>
                      <Text variant="label" color={colors.text}>{addResult.displayName}</Text>
                      <Text variant="caption" color={colors.textSecondary}>@{addResult.username}</Text>
                    </View>
                    <Text variant="label" color={colors.accent}>Добавить</Text>
                  </Pressable>
                )}
              </View>
            )}

            <Text variant="caption" color={colors.textSecondary} style={styles.sectionLabel}>
              УЧАСТНИКИ · {conv?.members.length ?? 0}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.memberRow, { borderBottomColor: colors.border }]}>
            <Avatar name={item.displayName} uri={item.avatarUrl ?? undefined} size="md" scheme={scheme} />
            <View style={styles.memberInfo}>
              <Text variant="label" color={colors.text}>
                {item.displayName}{item.id === myId ? ' (Вы)' : ''}
                {item.id === conv?.createdBy ? '  👑' : ''}
              </Text>
              {item.username ? (
                <Text variant="caption" color={colors.textSecondary}>@{item.username}</Text>
              ) : null}
            </View>
            {isCreator && item.id !== myId && (
              <Pressable onPress={() => handleRemoveMember(item.id, item.displayName)}>
                <Text variant="caption" color={colors.destructive}>Удалить</Text>
              </Pressable>
            )}
          </View>
        )}
        ListFooterComponent={
          <View style={styles.footer}>
            <Pressable
              style={[styles.leaveBtn, { borderColor: colors.destructive }]}
              onPress={handleLeave}
            >
              <Text variant="label" color={colors.destructive}>Покинуть группу</Text>
            </Pressable>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { paddingHorizontal: 8, paddingVertical: 4, minWidth: 48 },
  section: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  sectionLabel: { paddingHorizontal: 16, paddingVertical: 8, letterSpacing: 0.5 },
  nameEditRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nameInput: { flex: 1, fontSize: 16 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: { flex: 1, fontSize: 15 },
  searchBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  addResultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  memberRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  memberInfo: { flex: 1, gap: 2 },
  footer: { padding: 24, alignItems: 'center' },
  leaveBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 24, paddingVertical: 12 },
});
