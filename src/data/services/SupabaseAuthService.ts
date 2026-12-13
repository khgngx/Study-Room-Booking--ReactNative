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
    const { data, error } = await this.client.auth.signInWithPassword({
      email: normalized,
      password,
    });

    if (error || !data.user) {
      return {
        ok: false,
        reason: classifyAuthError(error?.message ?? ''),
        message: error?.message,
      };
    }

    const profile = await this.users.findById(data.user.id);
    const user: User = profile ?? {
      id: data.user.id,
      name: (data.user.user_metadata?.name as string | undefined) || normalized.split('@')[0],
      email: data.user.email ?? normalized,
      role: 'student',
      presence: 'online',
      studentId: (data.user.user_metadata?.student_id as string | undefined) || undefined,
    };

    return { ok: true, user };
  }

  async signUpStudent({ name, email, password, studentId }: SignUpStudentInput): Promise<AuthResult> {
    const normalized = normalizeEmail(email);
    const trimmedName = name.trim();
    const trimmedStudentId = studentId?.trim() || undefined;

    const { data, error } = await this.client.auth.signUp({
      email: normalized,
      password,
      options: {
        data: {
          name: trimmedName,
          student_id: trimmedStudentId ?? null,
        },
      },
    });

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

    const profile = data.session ? await this.users.findById(data.user.id) : undefined;
    const user: User = profile ?? {
      id: data.user.id,
      name: trimmedName,
      email: normalized,
      role: 'student',
      presence: 'online',
      studentId: trimmedStudentId,
    };
    await this.users.add(user);

    return { ok: true, user };
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut();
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
