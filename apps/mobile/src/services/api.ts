/**
 * Typed API client. Auto-refreshes access token on 401.
 * All requests go through `apiFetch` — never use raw fetch in screens.
 */
import * as SecureStore from 'expo-secure-store';

const BASE_URL = process.env['EXPO_PUBLIC_API_URL'] ?? 'http://localhost:3000/api/v1';

const REFRESH_TOKEN_KEY = 'slovo.refresh_token';
const ACCESS_TOKEN_KEY = 'slovo.access_token';

// ─── Token storage ────────────────────────────────────────────────────────────

export async function saveTokens(accessToken: string, refreshToken: string) {
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken),
    SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken),
  ]);
}

export async function clearTokens() {
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]);
}

export async function getAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
}

// ─── Core fetch ───────────────────────────────────────────────────────────────

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: unknown,
  ) {
    super(`API ${status}`);
  }
}

let isRefreshing = false;
let refreshQueue: Array<(token: string | null) => void> = [];

async function refreshAccessToken(): Promise<string | null> {
  if (isRefreshing) {
    return new Promise((resolve) => {
      refreshQueue.push(resolve);
    });
  }
  isRefreshing = true;
  try {
    const refreshToken = await getRefreshToken();
    if (!refreshToken) return null;

    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) {
      await clearTokens();
      refreshQueue.forEach((r) => r(null));
      refreshQueue = [];
      return null;
    }

    const data = (await res.json()) as { accessToken: string; refreshToken: string };
    await saveTokens(data.accessToken, data.refreshToken);
    refreshQueue.forEach((r) => r(data.accessToken));
    refreshQueue = [];
    return data.accessToken;
  } finally {
    isRefreshing = false;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {},
): Promise<T> {
  const { skipAuth, ...fetchOptions } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(fetchOptions.headers as Record<string, string>),
  };

  if (!skipAuth) {
    const token = await getAccessToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }

  let res = await fetch(`${BASE_URL}${path}`, { ...fetchOptions, headers });

  // Auto-refresh on 401
  if (res.status === 401 && !skipAuth) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      headers['Authorization'] = `Bearer ${newToken}`;
      res = await fetch(`${BASE_URL}${path}`, { ...fetchOptions, headers });
    }
  }

  if (!res.ok) {
    let body: unknown;
    try { body = await res.json(); } catch { body = null; }
    throw new ApiError(res.status, body);
  }

  return res.json() as Promise<T>;
}

// ─── Auth endpoints ───────────────────────────────────────────────────────────

export const auth = {
  sendCode: (phone: string) =>
    apiFetch<{ ok: boolean }>('/auth/phone/send-code', {
      method: 'POST',
      body: JSON.stringify({ phone }),
      skipAuth: true,
    }),

  verifyCode: (phone: string, code: string) =>
    apiFetch<{
      isNewUser: boolean;
      accessToken: string;
      refreshToken: string;
      user: { id: string; displayName: string; username: string | null; avatarUrl: string | null; bio: string | null };
    }>('/auth/phone/verify', {
      method: 'POST',
      body: JSON.stringify({ phone, code }),
      skipAuth: true,
    }),

  logout: (refreshToken: string) =>
    apiFetch<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),
};

// ─── User endpoints ───────────────────────────────────────────────────────────

export const users = {
  me: () => apiFetch<{
    id: string; displayName: string; username: string | null;
    avatarUrl: string | null; bio: string | null;
    privacy: { lastSeen: string; online: string; avatar: string; searchByUsername: boolean };
  }>('/users/me'),

  updateProfile: (data: { displayName?: string; bio?: string; avatarUrl?: string | null }) =>
    apiFetch<{ ok: boolean }>('/users/me', { method: 'PATCH', body: JSON.stringify(data) }),

  setUsername: (username: string | null) =>
    apiFetch<{ ok: boolean }>('/users/me/username', {
      method: 'PUT',
      body: JSON.stringify({ username }),
    }),

  updatePrivacy: (data: {
    lastSeen?: 'everyone' | 'contacts' | 'nobody';
    online?: 'everyone' | 'contacts' | 'nobody';
    avatar?: 'everyone' | 'contacts' | 'nobody';
    searchByUsername?: boolean;
  }) =>
    apiFetch<{ ok: boolean }>('/users/me/privacy', { method: 'PATCH', body: JSON.stringify(data) }),

  search: (username: string) =>
    apiFetch<{ id: string; displayName: string; username: string; avatarUrl: string | null; bio: string | null }>(
      `/users/search?username=${encodeURIComponent(username)}`,
    ),

  deleteAccount: () =>
    apiFetch<{ ok: boolean }>('/users/me', { method: 'DELETE' }),
};

// ─── Conversation endpoints ───────────────────────────────────────────────────

export interface ConversationDetails {
  id: string;
  type: 'direct' | 'group';
  name: string | null;
  avatarUrl: string | null;
  createdBy: string;
  disappearingTimer: number | null;
  members: Array<{ id: string; displayName: string; username: string; avatarUrl: string | null }>;
}

export const conversations = {
  getOrCreate: (userId: string) =>
    apiFetch<{ conversationId: string }>('/conversations/direct', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),

  createGroup: (name: string, memberIds: string[]) =>
    apiFetch<{ conversationId: string; name: string; memberIds: string[] }>('/conversations/group', {
      method: 'POST',
      body: JSON.stringify({ name, memberIds }),
    }),

  get: (id: string) => apiFetch<ConversationDetails>(`/conversations/${id}`),

  updateInfo: (id: string, name: string) =>
    apiFetch<{ ok: boolean }>(`/conversations/${id}/info`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),

  addMember: (id: string, userId: string) =>
    apiFetch<{ ok: boolean }>(`/conversations/${id}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),

  removeMember: (id: string, userId: string) =>
    apiFetch<{ ok: boolean }>(`/conversations/${id}/members/${userId}`, {
      method: 'DELETE',
    }),

  setTimer: (conversationId: string, seconds: number | null) =>
    apiFetch<{ ok: boolean }>(`/conversations/${conversationId}/timer`, {
      method: 'PATCH',
      body: JSON.stringify({ seconds }),
    }),
};

// ─── Notification endpoints ───────────────────────────────────────────────────

export const notifications = {
  registerToken: (token: string, platform: 'ios' | 'android' | 'web') =>
    apiFetch<{ ok: boolean }>('/notifications/token', {
      method: 'POST',
      body: JSON.stringify({ token, platform }),
    }),

  unregisterToken: (token: string) =>
    apiFetch<{ ok: boolean }>('/notifications/token', {
      method: 'DELETE',
      body: JSON.stringify({ token }),
    }),
};

// ─── Keys endpoints ───────────────────────────────────────────────────────────

export const keys = {
  register: (bundle: {
    identityKey: string;
    registrationId: number;
    signedPreKey: { keyId: number; publicKey: string; signature: string };
    oneTimePreKeys: Array<{ keyId: number; publicKey: string }>;
  }) => apiFetch<{ ok: boolean }>('/keys/register', { method: 'POST', body: JSON.stringify(bundle) }),

  uploadOneTime: (oneTimePreKeys: Array<{ keyId: number; publicKey: string }>) =>
    apiFetch<{ ok: boolean }>('/keys/one-time', { method: 'POST', body: JSON.stringify({ oneTimePreKeys }) }),

  count: () => apiFetch<{ count: number }>('/keys/count'),

  getBundle: (userId: string) =>
    apiFetch<{
      userId: string; deviceId: number; registrationId: number;
      identityKey: string;
      signedPreKey: { keyId: number; publicKey: string; signature: string };
      oneTimePreKey: { keyId: number; publicKey: string } | null;
    }>(`/keys/${userId}`),
};
