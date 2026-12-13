import type {
  AuthResult,
  AuthService,
  BookingRepository,
  SignUpStudentInput,
  UserRepository,
} from '../../domain/repositories';
import type { User } from '../../domain/types';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

function createUserId(): string {
  return `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export class LocalAuthService implements AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly bookings: BookingRepository,
  ) {}

  async signInWithPassword(email: string, password: string): Promise<AuthResult> {
    const user = await this.users.findByEmail(normalizeEmail(email));
    if (!user || !user.password || user.password !== password) {
      return { ok: false, reason: 'invalid_credentials' };
    }
    await this.bookings.setSession({ userId: user.id });
    return { ok: true, user };
  }

  async signUpStudent({ name, email, password, studentId }: SignUpStudentInput): Promise<AuthResult> {
    const normalized = normalizeEmail(email);
    const existing = await this.users.findByEmail(normalized);
    if (existing) {
      return { ok: false, reason: 'email_taken' };
    }
    const user: User = {
      id: createUserId(),
      name: name.trim(),
      email: normalized,
      password,
      role: 'student',
      studentId: studentId?.trim() || undefined,
    };
    await this.users.add(user);
    await this.bookings.setSession({ userId: user.id });
    return { ok: true, user };
  }

  async signOut(): Promise<void> {
    await this.bookings.setSession(null);
  }

  async getCurrentUserId(): Promise<string | null> {
    const session = await this.bookings.getSession();
    return session?.userId ?? null;
  }

  onAuthStateChange(_listener: (userId: string | null) => void): () => void {
    return () => undefined;
  }
}
