import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import {
  Onest_400Regular,
  Onest_500Medium,
  Onest_600SemiBold,
  Onest_700Bold,
} from '@expo-google-fonts/onest';
import { useAuthStore } from '../src/store/auth';
import { useSignalStore } from '../src/store/signal';
import { useCallStore } from '../src/store/call';
import { useLockStore } from '../src/store/lock';
import { wsManager } from '../src/services/ws';
import { registerPushToken, unregisterPushToken } from '../src/services/notifications';
import LockScreen from '../src/screens/Lock/LockScreen';
import type { ServerMessage } from '@slovo/protocol';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const router = useRouter();
  const [fontsLoaded, fontError] = useFonts({
    Onest: Onest_400Regular,
    'Onest-Medium': Onest_500Medium,
    'Onest-SemiBold': Onest_600SemiBold,
    'Onest-Bold': Onest_700Bold,
  });

  const { loadSession, isLoading, user } = useAuthStore();
  const { loadOrGenerate, registerIfNeeded } = useSignalStore();
  const callStore = useCallStore();
  const lockStore = useLockStore();

  // Delay before locking on background (ms) — avoids locking on quick app switches
  const bgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    loadSession();
    loadOrGenerate();
    lockStore.loadSettings();
  }, []);

  // Connect WS, register keys & push token when user authenticates
  useEffect(() => {
    if (user) {
      wsManager.connect();
      registerIfNeeded().catch(() => {});
      registerPushToken().catch(() => {});
    } else {
      wsManager.disconnect();
      unregisterPushToken().catch(() => {});
    }
  }, [user?.id]);

  // Biometric lock on background → foreground
  useEffect(() => {
    const handler = (state: AppStateStatus) => {
      if (state === 'background' || state === 'inactive') {
        bgTimer.current = setTimeout(() => lockStore.lock(), 3000);
      } else if (state === 'active') {
        if (bgTimer.current) {
          clearTimeout(bgTimer.current);
          bgTimer.current = null;
        }
        if (lockStore.locked && lockStore.enabled) {
          lockStore.unlock().catch(() => {});
        }
      }
    };

    const sub = AppState.addEventListener('change', handler);
    return () => sub.remove();
  }, [lockStore.locked, lockStore.enabled]);

  // Global WS listener for call signaling
  useEffect(() => {
    if (!user) return;
    const off = wsManager.on((raw) => {
      const msg = raw as unknown as ServerMessage;
      switch (msg.type) {
        case 'callOffer':
          callStore.onCallOffer(msg.from, msg.conversationId, msg.sdp, msg.peerName);
          router.push('/(app)/call');
          break;
        case 'callAnswer':
          void callStore.onCallAnswer(msg.sdp);
          break;
        case 'callIce':
          void callStore.onCallIce(msg.candidate);
          break;
        case 'callEnd':
          callStore.onCallEnd();
          break;
      }
    });
    return () => { off(); };
  }, [user?.id]);

  useEffect(() => {
    if ((fontsLoaded || fontError) && !isLoading) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError, isLoading]);

  if (!fontsLoaded && !fontError) return null;
  if (isLoading) return null;

  // Biometric lock overlay — shown over entire app when locked
  if (user && lockStore.enabled && lockStore.locked) {
    return <LockScreen />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="auth" />
      <Stack.Screen name="(app)" />
    </Stack>
  );
}
