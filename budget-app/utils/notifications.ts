import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { api } from './apiClient';
import { router as expoRouter } from 'expo-router';
type Router = typeof expoRouter;

const PUSH_TOKEN_KEY = 'expoPushToken';

// Check if we're running in Expo Go (push notifications removed in SDK 53+)
const isExpoGo = Constants.appOwnership === 'expo';

// Configure how notifications appear when the app is in the foreground.
if (!isExpoGo) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Registers the device for push notifications and sends the token to the backend.
 * Should be called after the user is authenticated.
 */
export async function registerForPushNotifications(): Promise<string | null> {
  // Expo push tokens and tap handling are native-only; in a browser these
  // APIs throw "not available on web".
  if (Platform.OS === 'web') {
    return null;
  }

  if (isExpoGo) {
    console.log('Push notifications are not supported in Expo Go — use a development build');
    return null;
  }

  if (!Device.isDevice) {
    console.log('Push notifications require a physical device');
    return null;
  }

  try {
    // Check / request permissions
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.log('Push notification permission not granted');
      return null;
    }

    // Android needs a notification channel
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#c084fc',
      });
    }

    // Get the Expo push token
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const tokenData = await Notifications.getExpoPushTokenAsync({
      projectId: projectId ?? '15c3004a-989d-45ed-ae17-903dae308ca9',
    });
    const token = tokenData.data;

    // Only register with backend if the token has changed
    const previousToken = await AsyncStorage.getItem(PUSH_TOKEN_KEY);
    if (token !== previousToken) {
      const userId = await api.getUserId();
      if (userId) {
        await api.post('/auth/push-token', {
          user_id: userId,
          token,
          platform: 'expo',
        });
        await AsyncStorage.setItem(PUSH_TOKEN_KEY, token);
        console.log('Push token registered:', token);
      }
    }

    return token;
  } catch (err) {
    console.error('Failed to register push notifications:', err);
    return null;
  }
}

/**
 * Routes the app based on a tapped notification's data payload.
 * - { type: 'nudge', action_type, action_data } → open the seeded advisor chat
 *   (ask_ai) or navigate to the target screen (navigate_to).
 * - { screen } → navigate to that screen (legacy).
 */
function routeFromNotificationData(router: Router, data?: Record<string, string>) {
  if (!data) return;

  if (data.type === 'nudge') {
    if (data.action_type === 'ask_ai') {
      router.push({
        pathname: '/(tabs)/ai-chat',
        params: data.action_data ? { seed: data.action_data } : {},
      } as any);
    } else if (data.action_type === 'navigate_to' && data.action_data) {
      router.push(data.action_data as any);
    } else {
      router.push('/(tabs)/dashboard' as any);
    }
    return;
  }

  if (data.screen) {
    router.push(data.screen as any);
  }
}

/**
 * Sets up notification response handlers for tap-to-navigate.
 * Call this once in the root layout.
 */
export function setupNotificationHandlers(router: Router) {
  if (isExpoGo || Platform.OS === 'web') {
    return () => {};
  }

  // Handle a tap that launched the app from a killed state.
  Notifications.getLastNotificationResponseAsync().then((response) => {
    if (response) {
      const data = response.notification.request.content.data as Record<string, string> | undefined;
      routeFromNotificationData(router, data);
    }
  });

  // When user taps a notification while the app is running/backgrounded.
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as Record<string, string> | undefined;
    routeFromNotificationData(router, data);
  });

  return () => {
    subscription.remove();
  };
}

/**
 * Removes the stored push token and unregisters from the backend.
 */
export async function unregisterPushToken(): Promise<void> {
  const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY);
  if (token) {
    try {
      await api.delete('/auth/push-token', { token } as any);
    } catch {
      // ignore — best effort
    }
    await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
  }
}
