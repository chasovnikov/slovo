/**
 * Biometric lock store.
 *
 * When enabled, the app prompts biometrics every time it returns from background.
 * Setting is persisted in SecureStore.
 */
import { create } from 'zustand';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

const LOCK_KEY = 'slovo.biometric_lock_enabled';

interface LockState {
  enabled: boolean;
  locked: boolean;
  supported: boolean; // device has biometrics enrolled

  loadSettings(): Promise<void>;
  setEnabled(enabled: boolean): Promise<void>;
  lock(): void;
  unlock(): Promise<boolean>; // returns true on success
}

export const useLockStore = create<LockState>((set, get) => ({
  enabled: false,
  locked: false,
  supported: false,

  async loadSettings() {
    const [enrolledLevel, raw] = await Promise.all([
      LocalAuthentication.getEnrolledLevelAsync(),
      SecureStore.getItemAsync(LOCK_KEY),
    ]);
    const supported = enrolledLevel !== LocalAuthentication.SecurityLevel.NONE;
    const enabled = raw === 'true' && supported;
    set({ supported, enabled });
  },

  async setEnabled(enabled) {
    await SecureStore.setItemAsync(LOCK_KEY, String(enabled));
    set({ enabled });
    // Immediately lock if enabling
    if (enabled) set({ locked: true });
  },

  lock() {
    if (get().enabled) set({ locked: true });
  },

  async unlock() {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Разблокировать Slovo',
      fallbackLabel: 'Введите код',
      disableDeviceFallback: false,
    });
    if (result.success) {
      set({ locked: false });
      return true;
    }
    return false;
  },
}));
