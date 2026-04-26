/**
 * Push notification registration and handler setup.
 *
 * Token registration requires a real device + Expo project ID.
 * In development (Expo Go / simulator) token may not be available — this is expected.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { notifications as notificationsApi } from './api';

// Show notifications in foreground as alert + sound
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/** Request permission and register Expo push token with the server. */
export async function registerPushToken(): Promise<void> {
  const { status: existing } = await Notifications.getPermissionsAsync();
  let granted = existing === 'granted';

  if (!granted) {
    const { status } = await Notifications.requestPermissionsAsync();
    granted = status === 'granted';
  }

  if (!granted) return;

  try {
    const tokenData = await Notifications.getExpoPushTokenAsync();
    const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
    await notificationsApi.registerToken(tokenData.data, platform as 'ios' | 'android' | 'web');
  } catch {
    // Non-critical — push is optional
  }
}

/** Unregister token on logout. */
export async function unregisterPushToken(): Promise<void> {
  try {
    const tokenData = await Notifications.getExpoPushTokenAsync();
    await notificationsApi.unregisterToken(tokenData.data);
  } catch {
    // Ignore
  }
}

/** Set app badge count. */
export async function setBadgeCount(count: number): Promise<void> {
  await Notifications.setBadgeCountAsync(count);
}
