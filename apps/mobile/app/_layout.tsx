import { useEffect } from 'react';
import { Stack } from 'expo-router';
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
import { wsManager } from '../src/services/ws';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Onest: Onest_400Regular,
    'Onest-Medium': Onest_500Medium,
    'Onest-SemiBold': Onest_600SemiBold,
    'Onest-Bold': Onest_700Bold,
  });

  const { loadSession, isLoading, user } = useAuthStore();
  const { loadOrGenerate, registerIfNeeded } = useSignalStore();

  useEffect(() => {
    loadSession();
    loadOrGenerate();
  }, []);

  // Connect WS and register Signal keys when user is authenticated
  useEffect(() => {
    if (user) {
      wsManager.connect();
      registerIfNeeded().catch(() => {});
    } else {
      wsManager.disconnect();
    }
  }, [user?.id]);

  useEffect(() => {
    if ((fontsLoaded || fontError) && !isLoading) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError, isLoading]);

  if (!fontsLoaded && !fontError) return null;
  if (isLoading) return null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="auth" />
      <Stack.Screen name="(app)" />
    </Stack>
  );
}
