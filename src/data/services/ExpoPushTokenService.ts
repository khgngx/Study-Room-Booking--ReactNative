import type { SupabaseClient } from '@supabase/supabase-js';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Registers the device's Expo Push Token and stores it in `public.push_tokens` for server-side
 * waitlist and building-staff alerts. Gracefully returns null on Web, Expo Go without EAS projectId,
 * or when notification permission is denied.
 */
export class ExpoPushTokenService {
  constructor(private readonly client: SupabaseClient | null) {}

  async registerForUser(userId: string): Promise<string | null> {
    if (
      Platform.OS === 'web' ||
      !this.client ||
      Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    ) {
      return null;
    }

    try {
      const existing = await Notifications.getPermissionsAsync();
      let granted = existing.granted;
      if (!granted && existing.canAskAgain) {
        granted = (await Notifications.requestPermissionsAsync()).granted;
      }
      if (!granted) return null;

      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      if (!projectId) return null;

      const tokenResult = await Notifications.getExpoPushTokenAsync({ projectId });
      const token = tokenResult.data;
      if (!token) return null;

      const platform: 'ios' | 'android' = Platform.OS === 'ios' ? 'ios' : 'android';
      await this.client
        .from('push_tokens')
        .upsert(
          { user_id: userId, token, platform, updated_at: new Date().toISOString() },
          { onConflict: 'token' },
        );

      return token;
    } catch {
      return null;
    }
  }
}
