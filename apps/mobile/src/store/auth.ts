import { create } from 'zustand';
import { auth as authApi, users as usersApi, saveTokens, clearTokens, getAccessToken, getRefreshToken } from '../services/api';

export interface User {
  id: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  bio: string | null;
}

interface AuthState {
  user: User | null;
  isLoading: boolean;
  setUser: (user: User) => void;
  loadSession: () => Promise<void>;
  sendCode: (phone: string) => Promise<void>;
  verifyCode: (phone: string, code: string) => Promise<{ isNewUser: boolean }>;
  updateProfile: (data: { displayName?: string; bio?: string }) => Promise<void>;
  setUsername: (username: string | null) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isLoading: true,

  setUser: (user) => set({ user }),

  loadSession: async () => {
    try {
      const token = await getAccessToken();
      if (!token) {
        set({ isLoading: false });
        return;
      }
      const me = await usersApi.me();
      set({ user: me, isLoading: false });
    } catch {
      await clearTokens();
      set({ user: null, isLoading: false });
    }
  },

  sendCode: async (phone) => {
    await authApi.sendCode(phone);
  },

  verifyCode: async (phone, code) => {
    const result = await authApi.verifyCode(phone, code);
    await saveTokens(result.accessToken, result.refreshToken);
    set({ user: result.user });
    return { isNewUser: result.isNewUser };
  },

  updateProfile: async (data) => {
    await usersApi.updateProfile(data);
    const current = get().user;
    if (current) {
      set({
        user: {
          ...current,
          displayName: data.displayName ?? current.displayName,
          bio: data.bio !== undefined ? data.bio : current.bio,
        },
      });
    }
  },

  setUsername: async (username) => {
    await usersApi.setUsername(username);
    const current = get().user;
    if (current) set({ user: { ...current, username } });
  },

  logout: async () => {
    try {
      const refreshToken = await getRefreshToken();
      if (refreshToken) await authApi.logout(refreshToken);
    } catch {}
    await clearTokens();
    set({ user: null });
  },
}));
