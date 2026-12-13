import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { getSupabaseConfig } from './config';

let cachedClient: SupabaseClient | null = null;
let appStateWired = false;

/**
 * Lazily creates the singleton Supabase client when EXPO_PUBLIC_SUPABASE_URL and
 * EXPO_PUBLIC_SUPABASE_ANON_KEY are configured.
 */
export function getSupabaseClient(): SupabaseClient {
  if (cachedClient) return cachedClient;

  const config = getSupabaseConfig();
  if (!config) {
    throw new Error(
      'Supabase is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env.local.',
    );
  }

  cachedClient = createClient(config.url, config.anonKey, {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === 'web',
    },
  });

  if (Platform.OS !== 'web' && !appStateWired) {
    appStateWired = true;
    AppState.addEventListener('change', (state) => {
      if (!cachedClient) return;
      if (state === 'active') {
        void cachedClient.auth.startAutoRefresh();
      } else {
        void cachedClient.auth.stopAutoRefresh();
      }
    });
  }

  return cachedClient;
}

/** Test-only helper to reset the cached client. */
export function resetSupabaseClient(): void {
  cachedClient = null;
}
