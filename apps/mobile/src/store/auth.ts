import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';

interface User {
  id: string;
  displayName: string;
  username?: string;
  avatarUrl?: string;
  bio?: string;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  isLoading: boolean;
  setUser: (user: User, accessToken: string) => void;
  clearSession: () => void;
  loadSession: () => Promise<void>;
}

const REFRESH_TOKEN_KEY = 'slovo.refresh_token';

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  isLoading: true,

  setUser: (user, accessToken) => {
    set({ user, accessToken, isLoading: false });
  },

  clearSession: async () => {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
    set({ user: null, accessToken: null, isLoading: false });
  },

  loadSession: async () => {
    try {
      const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
      if (!refreshToken) {
        set({ isLoading: false });
        return;
      }
      // TODO (Step 1): exchange refresh token for access token via API
      set({ isLoading: false });
    } catch {
      set({ isLoading: false });
    }
  },
}));

export async function storeRefreshToken(token: string) {
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
}
