import {
  CancelBookingUseCase,
  CancelUpcomingForRoomUseCase,
  ChangePresenceUseCase,
  CheckInUseCase,
  CreateBookingUseCase,
  MarkNoShowUseCase,
} from '../application/useCases';
import { AsyncStorageBookingRepository } from '../data/repositories/AsyncStorageBookingRepository';
import { AsyncStoragePolicyRepository } from '../data/repositories/AsyncStoragePolicyRepository';
import { AsyncStorageRoomRepository } from '../data/repositories/AsyncStorageRoomRepository';
import { AsyncStorageUserRepository } from '../data/repositories/AsyncStorageUserRepository';
import { SupabaseBookingRepository } from '../data/repositories/SupabaseBookingRepository';
import { SupabasePolicyRepository } from '../data/repositories/SupabasePolicyRepository';
import { SupabaseRoomRepository } from '../data/repositories/SupabaseRoomRepository';
import { SupabaseUserRepository } from '../data/repositories/SupabaseUserRepository';
import type {
  ManagedBookingRepository,
  ManagedPolicyRepository,
  ManagedRoomRepository,
  ManagedUserRepository,
} from '../data/repositories/types';
import { ExpoReminderService } from '../data/services/ExpoReminderService';
import { LocalAuthService } from '../data/services/LocalAuthService';
import { SupabaseAuthService } from '../data/services/SupabaseAuthService';
import { SupabaseStorageService } from '../data/services/SupabaseStorageService';
import { getSupabaseClient } from '../data/supabase/client';
import { isSupabaseConfigured } from '../data/supabase/config';
import type { AuthService } from '../domain/repositories';

export const isSupabaseBackend = isSupabaseConfigured();

let bookingRepository: ManagedBookingRepository;
let roomRepository: ManagedRoomRepository;
let userRepository: ManagedUserRepository;
let policyRepository: ManagedPolicyRepository;
let authServiceInstance: AuthService;
let storageServiceInstance: SupabaseStorageService | null = null;

if (isSupabaseBackend) {
  const client = getSupabaseClient();
  bookingRepository = new SupabaseBookingRepository(client);
  roomRepository = new SupabaseRoomRepository(client);
  userRepository = new SupabaseUserRepository(client);
  policyRepository = new SupabasePolicyRepository(client);
  authServiceInstance = new SupabaseAuthService(client, userRepository);
  storageServiceInstance = new SupabaseStorageService(client);
} else {
  bookingRepository = new AsyncStorageBookingRepository();
  roomRepository = new AsyncStorageRoomRepository();
  userRepository = new AsyncStorageUserRepository();
  policyRepository = new AsyncStoragePolicyRepository();
  authServiceInstance = new LocalAuthService(userRepository, bookingRepository);
}

const reminderService = new ExpoReminderService();
const managedRepositories = [bookingRepository, roomRepository, userRepository, policyRepository] as const;

export const repositories = {
  bookings: bookingRepository,
  rooms: roomRepository,
  users: userRepository,
  policies: policyRepository,
};

export const authService: AuthService = authServiceInstance;
export const storageService: SupabaseStorageService | null = storageServiceInstance;

export const useCases = {
  createBooking: new CreateBookingUseCase({
    bookings: bookingRepository,
    rooms: roomRepository,
    users: userRepository,
    policies: policyRepository,
    reminders: reminderService,
  }),
  cancelBooking: new CancelBookingUseCase({
    bookings: bookingRepository,
    users: userRepository,
    reminders: reminderService,
  }),
  checkIn: new CheckInUseCase({
    bookings: bookingRepository,
    rooms: roomRepository,
    users: userRepository,
  }),
  markNoShow: new MarkNoShowUseCase({
    bookings: bookingRepository,
    users: userRepository,
  }),
  changePresence: new ChangePresenceUseCase({
    bookings: bookingRepository,
    rooms: roomRepository,
    users: userRepository,
    policies: policyRepository,
    reminders: reminderService,
  }),
  cancelUpcomingForRoom: new CancelUpcomingForRoomUseCase({
    bookings: bookingRepository,
    reminders: reminderService,
  }),
};

export function areRepositoriesHydrated(): boolean {
  return managedRepositories.every((repo) => repo.hasHydrated());
}

export function subscribeRepositoriesHydration(listener: () => void): () => void {
  const unsubscribers = managedRepositories.map((repo) => repo.onFinishHydration(listener));
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

export async function rehydrateRepositories(): Promise<void> {
  await Promise.all(managedRepositories.map((repo) => repo.rehydrate()));
}

/**
 * Starts Realtime subscriptions across all repositories that support live updates.
 * Returns a cleanup callback to tear down every Supabase Realtime channel.
 */
export function startRealtimeSync(): () => void {
  const cleanups = managedRepositories
    .map((repo) => repo.startRealtime?.())
    .filter((cleanup): cleanup is () => void => typeof cleanup === 'function');
  return () => cleanups.forEach((cleanup) => cleanup());
}

if (isSupabaseBackend) {
  authService.onAuthStateChange((userId) => {
    void bookingRepository.setSession(userId ? { userId } : null);
    void rehydrateRepositories();
  });
}
