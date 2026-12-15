import { create } from 'zustand';

import { authService, isSupabaseBackend, rehydrateRepositories, repositories } from '../../di/container';
import type { AuthResult, SignUpStudentInput } from '../../domain/repositories';
import type { Building, Presence, User, UserRole } from '../../domain/types';
import { createId } from './storage';

export type RegisterResult = { ok: true; user: User } | { ok: false; reason: 'email_taken' };

interface AccountState {
  users: User[];
  authenticate: (email: string, password: string) => User | null;
  signInWithPassword: (email: string, password: string) => Promise<AuthResult>;
  register: (input: { name: string; email: string; password: string; studentId: string }) => RegisterResult;
  signUpStudent: (input: SignUpStudentInput) => Promise<AuthResult>;
  updateProfile: (id: string, changes: Pick<User, 'name' | 'studentId'>) => void;
  /** Pass undefined to go back to the initials. */
  setAvatar: (id: string, avatarUrl: string | undefined) => void;
  setPresence: (id: string, presence: Presence) => void;
  setRole: (id: string, role: UserRole) => void;
  setAssignedBuildings: (id: string, buildings: Building[]) => void;
}

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const initial = repositories.users.getSnapshot();
let syncingFromRepo = false;

export const useAccountStore = create<AccountState>()((_, get) => ({
  users: initial.users,

  authenticate: (email, password) =>
    get().users.find((user) => user.email === normalizeEmail(email) && Boolean(user.password) && user.password === password) ?? null,

  signInWithPassword: async (email, password) => {
    const result = await authService.signInWithPassword(email, password);
    if (result.ok && isSupabaseBackend) {
      await repositories.users.add(result.user);
      await repositories.bookings.setSession({ userId: result.user.id });
      void rehydrateRepositories();
    }
    return result;
  },

  // Self-registration always creates a student; staff roles are granted by a facility manager.
  register: ({ name, email, password, studentId }) => {
    const normalized = normalizeEmail(email);
    if (get().users.some((user) => user.email === normalized)) return { ok: false, reason: 'email_taken' };
    const user: User = {
      id: createId('user'),
      name: name.trim(),
      email: normalized,
      password,
      role: 'student',
      studentId: studentId.trim() || undefined,
    };
    void repositories.users.add(user).catch(() => undefined);
    return { ok: true, user };
  },

  signUpStudent: async (input) => {
    const result = await authService.signUpStudent(input);
    if (result.ok && isSupabaseBackend) {
      await repositories.users.add(result.user);
      await repositories.bookings.setSession({ userId: result.user.id });
      void rehydrateRepositories();
    }
    return result;
  },

  updateProfile: (id, changes) => {
    void repositories.users.update(id, changes).catch(() => undefined);
  },

  setAvatar: (id, avatarUrl) => {
    void repositories.users.update(id, { avatarUrl }).catch(() => undefined);
  },

  setPresence: (id, presence) => {
    void repositories.users.update(id, { presence }).catch(() => undefined);
  },

  setRole: (id, role) => {
    const current = get().users.find((user) => user.id === id);
    if (!current) return;
    void repositories.users
      .update(id, {
        role,
        assignedBuildings: role === 'lab_staff' ? (current.assignedBuildings ?? []) : undefined,
      })
      .catch(() => undefined);
  },

  setAssignedBuildings: (id, buildings) => {
    void repositories.users.update(id, { assignedBuildings: buildings }).catch(() => undefined);
  },
}));

repositories.users.subscribe((snapshot) => {
  syncingFromRepo = true;
  try {
    useAccountStore.setState({ users: snapshot.users });
  } finally {
    syncingFromRepo = false;
  }
});

useAccountStore.subscribe((state, prev) => {
  if (syncingFromRepo || state.users === prev.users) return;
  void repositories.users.replaceSnapshot({ users: state.users }).catch(() => undefined);
});
