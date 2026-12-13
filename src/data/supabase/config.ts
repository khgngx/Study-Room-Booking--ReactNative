export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface SupabaseEnv {
  EXPO_PUBLIC_SUPABASE_URL?: string;
  EXPO_PUBLIC_SUPABASE_ANON_KEY?: string;
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
}

const trimEnv = (value: string | undefined): string => value?.trim() ?? '';

/**
 * Reads public Supabase credentials from Expo environment variables.
 * Static dot-access is preserved so Metro/Babel inlines EXPO_PUBLIC_* at build time.
 * Never reads or accepts a service_role key on the client.
 */
export function getSupabaseConfig(env?: SupabaseEnv): SupabaseConfig | null {
  const url = trimEnv(env ? env.EXPO_PUBLIC_SUPABASE_URL : process.env.EXPO_PUBLIC_SUPABASE_URL);
  const anonKey =
    trimEnv(env ? env.EXPO_PUBLIC_SUPABASE_ANON_KEY : process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY) ||
    trimEnv(env ? env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY : process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function isSupabaseConfigured(env?: SupabaseEnv): boolean {
  return getSupabaseConfig(env) !== null;
}
