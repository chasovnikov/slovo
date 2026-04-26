import { Stack } from 'expo-router';
import { Redirect } from 'expo-router';
import { useAuthStore } from '../../src/store/auth';

export default function AppLayout() {
  const { user } = useAuthStore();

  if (!user) {
    return <Redirect href="/auth/welcome" />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
      }}
    />
  );
}
