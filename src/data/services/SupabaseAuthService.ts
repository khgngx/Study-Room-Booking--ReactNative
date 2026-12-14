import type { SupabaseClient } from '@supabase/supabase-js';

import type {
  AuthFailureReason,
  AuthResult,
  AuthService,
  SignUpStudentInput,
  UserRepository,
} from '../../domain/repositories';
import type { User } from '../../domain/types';

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const AUTH_TIMEOUT_MS = 12_000;
const PROFILE_LOOKUP_TIMEOUT_MS = 4_000;
const SIGN_OUT_TIMEOUT_MS = 3_000;

class TimeoutError extends Error {
  constructor(message = 'Request timeout') {
    super(message);
    this.name = 'TimeoutError';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => reject(new TimeoutError()), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function classifyAuthError(message: string): AuthFailureReason {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login') || lower.includes('invalid credentials') || lower.includes('email not confirmed')) {
    return 'invalid_credentials';
  }
  if (lower.includes('already registered') || lower.includes('already exists') || lower.includes('duplicate')) {
    return 'email_taken';
  }
  if (lower.includes('password')) {
    return 'weak_password';
  }
  if (lower.includes('network') || lower.includes('fetch') || lower.includes('timeout')) {
    return 'network_error';
  }
  return 'unknown';
}

export class SupabaseAuthService implements AuthService {
  constructor(
    private readonly client: SupabaseClient,
    private readonly users: UserRepository,
  ) {}

  async signInWithPassword(email: string, password: string): Promise<AuthResult> {
    const normalized = normalizeEmail(email);
    let data: { user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> } | null };
    let error: { message?: string } | null;

    try {
      const response = await withTimeout(
        this.client.auth.signInWithPassword({ email: normalized, password }),
        AUTH_TIMEOUT_MS,
      );
      data = response.data;
      error = response.error;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Network request failed';
      return { ok: false, reason: 'network_error', message };
    }

    if (error || !data.user) {
      return {
        ok: false,
        reason: classifyAuthError(error?.message ?? ''),
        message: error?.message,
      };
    }

    let profile: User | undefined;
    try {
      profile = await withTimeout(this.users.findById(data.user.id), PROFILE_LOOKUP_TIMEOUT_MS);
    } catch {
      profile = undefined;
    }

    const user: User = profile ?? {
      id: data.user.id,
      name: (data.user.user_metadata?.name as string | undefined) || normalized.split('@')[0],
      email: data.user.email ?? normalized,
      role: 'student',
      presence: 'online',
      studentId: (data.user.user_metadata?.student_id as string | undefined) || undefined,
    };

    try {
      await this.users.add(user);
    } catch {
      // Keep sign-in succeeding even if local cache persistence fails transiently.
    }

    return { ok: true, user };
  }

  async signUpStudent({ name, email, password, studentId }: SignUpStudentInput): Promise<AuthResult> {
    const normalized = normalizeEmail(email);
    const trimmedName = name.trim();
    const trimmedStudentId = studentId?.trim() || undefined;

    let data: {
      user: { id: string; email?: string | null; identities?: unknown[] | null } | null;
      session: unknown;
    };
    let error: { message?: string } | null;

    try {
      const response = await withTimeout(
        this.client.auth.signUp({
          email: normalized,
          password,
          options: {
            data: {
              name: trimmedName,
              student_id: trimmedStudentId ?? null,
            },
          },
        }),
        AUTH_TIMEOUT_MS,
      );
      data = response.data;
      error = response.error;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Network request failed';
      return { ok: false, reason: 'network_error', message };
    }

    if (error || !data.user) {
      return {
        ok: false,
        reason: classifyAuthError(error?.message ?? ''),
        message: error?.message,
      };
    }

    // Supabase returns an obfuscated user with empty identities if the email already exists.
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return { ok: false, reason: 'email_taken' };
    }

    let profile: User | undefined;
    if (data.session) {
      try {
        profile = await withTimeout(this.users.findById(data.user.id), PROFILE_LOOKUP_TIMEOUT_MS);
      } catch {
        profile = undefined;
      }
    }

    const user: User = profile ?? {
      id: data.user.id,
      name: trimmedName,
      email: normalized,
      role: 'student',
      presence: 'online',
      studentId: trimmedStudentId,
    };

    try {
      await this.users.add(user);
    } catch {
      // Keep sign-up succeeding even if local cache persistence fails transiently.
    }

    return { ok: true, user };
  }

  async signOut(): Promise<void> {
    try {
      await withTimeout(this.client.auth.signOut(), SIGN_OUT_TIMEOUT_MS);
    } catch {
      // Sign-out clears local session even if the network call fails or times out.
    }
  }

  async getCurrentUserId(): Promise<string | null> {
    const { data } = await this.client.auth.getSession();
    return data.session?.user?.id ?? null;
  }

  onAuthStateChange(listener: (userId: string | null) => void): () => void {
    const { data } = this.client.auth.onAuthStateChange((_event, session) => {
      listener(session?.user?.id ?? null);
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }
}
