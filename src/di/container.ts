import {
  CancelBookingUseCase,
  CancelUpcomingForRoomUseCase,
  ChangePresenceUseCase,
  CheckInUseCase,
  CreateBookingUseCase,
  CreateRecurringBookingUseCase,
  JoinWaitlistUseCase,
  LeaveWaitlistUseCase,
  MarkNoShowUseCase,
  ResolveMaintenanceReportUseCase,
  RunAssistantUseCase,
  SubmitMaintenanceReportUseCase,
  SyncOutboxUseCase,
} from '../application/useCases';
import { getAiServiceUrl } from '../data/ai/config';
import { HttpAiService } from '../data/ai/HttpAiService';
import {
  CachedPolicyRepository,
  CachedRoomRepository,
  CachedUserRepository,
} from '../data/offline/CachedRepositories';
import { createLocalDatabase } from '../data/offline/localDatabase';
import { LocalOutboxRepository } from '../data/offline/LocalOutboxRepository';
import { NetInfoConnectivityService } from '../data/offline/NetInfoConnectivityService';
import { OfflineBookingRepository } from '../data/offline/OfflineBookingRepository';
import { AsyncStorageBookingRepository } from '../data/repositories/AsyncStorageBookingRepository';
import { AsyncStorageMaintenanceReportRepository } from '../data/repositories/AsyncStorageMaintenanceReportRepository';
import { AsyncStoragePolicyRepository } from '../data/repositories/AsyncStoragePolicyRepository';
import { AsyncStorageRoomRepository } from '../data/repositories/AsyncStorageRoomRepository';
import { AsyncStorageUserRepository } from '../data/repositories/AsyncStorageUserRepository';
import { AsyncStorageWaitlistRepository } from '../data/repositories/AsyncStorageWaitlistRepository';
import { SupabaseBookingRepository } from '../data/repositories/SupabaseBookingRepository';
import { SupabaseMaintenanceReportRepository } from '../data/repositories/SupabaseMaintenanceReportRepository';
import { SupabasePolicyRepository } from '../data/repositories/SupabasePolicyRepository';
import { SupabaseRoomRepository } from '../data/repositories/SupabaseRoomRepository';
import { SupabaseUserRepository } from '../data/repositories/SupabaseUserRepository';
import { SupabaseWaitlistRepository } from '../data/repositories/SupabaseWaitlistRepository';
import type {
  ManagedBookingRepository,
  ManagedMaintenanceReportRepository,
  ManagedPolicyRepository,
  ManagedRoomRepository,
  ManagedUserRepository,
  ManagedWaitlistRepository,
} from '../data/repositories/types';
import { ExpoPushTokenService } from '../data/services/ExpoPushTokenService';
import { ExpoReminderService } from '../data/services/ExpoReminderService';
import { LocalAuthService } from '../data/services/LocalAuthService';
import { SupabaseAuthService } from '../data/services/SupabaseAuthService';
import { SupabaseStorageService } from '../data/services/SupabaseStorageService';
import { getSupabaseClient } from '../data/supabase/client';
import { isSupabaseConfigured } from '../data/supabase/config';
import type { AuthService, ConnectivityService } from '../domain/repositories';

export const isSupabaseBackend = isSupabaseConfigured();

const localDb = createLocalDatabase();
const outboxRepositoryInstance = new LocalOutboxRepository(localDb);
const connectivityServiceInstance: ConnectivityService = new NetInfoConnectivityService();

let bookingRepository: ManagedBookingRepository;
let roomRepository: ManagedRoomRepository;
let userRepository: ManagedUserRepository;
let policyRepository: ManagedPolicyRepository;
let waitlistRepository: ManagedWaitlistRepository;
let maintenanceReportRepository: ManagedMaintenanceReportRepository;
let authServiceInstance: AuthService;
let storageServiceInstance: SupabaseStorageService | null = null;
let pushTokenServiceInstance: ExpoPushTokenService;
let syncOutboxUseCase: SyncOutboxUseCase;

if (isSupabaseBackend) {
  const client = getSupabaseClient();
  const remoteBookings = new SupabaseBookingRepository(client);
  const remoteRooms = new SupabaseRoomRepository(client);
  const remoteUsers = new SupabaseUserRepository(client);
  const remotePolicies = new SupabasePolicyRepository(client);

  const offlineBookings = new OfflineBookingRepository(
    localDb,
    outboxRepositoryInstance,
    remoteBookings,
    connectivityServiceInstance,
  );
  bookingRepository = offlineBookings;
  roomRepository = new CachedRoomRepository(localDb, remoteRooms, connectivityServiceInstance);
  userRepository = new CachedUserRepository(localDb, remoteUsers, connectivityServiceInstance);
  policyRepository = new CachedPolicyRepository(localDb, remotePolicies, connectivityServiceInstance);
  waitlistRepository = new SupabaseWaitlistRepository(client);
  maintenanceReportRepository = new SupabaseMaintenanceReportRepository(client);
  authServiceInstance = new SupabaseAuthService(client, userRepository);
  storageServiceInstance = new SupabaseStorageService(client);
  pushTokenServiceInstance = new ExpoPushTokenService(client);

  syncOutboxUseCase = new SyncOutboxUseCase({
    outbox: outboxRepositoryInstance,
    remoteBookings,
    connectivity: connectivityServiceInstance,
    onConflict: (mutation) => offlineBookings.rollbackMutation(mutation),
    onPermissionDenied: (mutation) => offlineBookings.rollbackMutation(mutation),
  });

  offlineBookings.setOnMutationQueued(() => {
    void syncOutboxUseCase.execute();
  });
} else {
  bookingRepository = new AsyncStorageBookingRepository();
  roomRepository = new AsyncStorageRoomRepository();
  userRepository = new AsyncStorageUserRepository();
  policyRepository = new AsyncStoragePolicyRepository();
  waitlistRepository = new AsyncStorageWaitlistRepository();
  maintenanceReportRepository = new AsyncStorageMaintenanceReportRepository();
  authServiceInstance = new LocalAuthService(userRepository, bookingRepository);
  pushTokenServiceInstance = new ExpoPushTokenService(null);
  syncOutboxUseCase = new SyncOutboxUseCase({
    outbox: outboxRepositoryInstance,
    remoteBookings: bookingRepository,
    connectivity: connectivityServiceInstance,
  });
}

const reminderService = new ExpoReminderService();
const aiServiceUrl = getAiServiceUrl();
// Null keeps the assistant on its offline rule baseline (no voice) until a service URL is set.
const aiService = aiServiceUrl ? new HttpAiService(aiServiceUrl) : null;
const managedRepositories = [
  bookingRepository,
  roomRepository,
  userRepository,
  policyRepository,
  waitlistRepository,
  maintenanceReportRepository,
] as const;

export const repositories = {
  bookings: bookingRepository,
  rooms: roomRepository,
  users: userRepository,
  policies: policyRepository,
  outbox: outboxRepositoryInstance,
  waitlist: waitlistRepository,
  maintenanceReports: maintenanceReportRepository,
};

export const authService: AuthService = authServiceInstance;
export const storageService: SupabaseStorageService | null = storageServiceInstance;
export const connectivityService: ConnectivityService = connectivityServiceInstance;
export const pushTokenService: ExpoPushTokenService = pushTokenServiceInstance;

const createBookingUseCase = new CreateBookingUseCase({
  bookings: bookingRepository,
  rooms: roomRepository,
  users: userRepository,
  policies: policyRepository,
  reminders: reminderService,
});

export const useCases = {
  createBooking: createBookingUseCase,
  createRecurringBooking: new CreateRecurringBookingUseCase(createBookingUseCase),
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
    rooms: roomRepository,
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
  syncOutbox: syncOutboxUseCase,
  joinWaitlist: new JoinWaitlistUseCase({
    waitlist: waitlistRepository,
    rooms: roomRepository,
    users: userRepository,
  }),
  leaveWaitlist: new LeaveWaitlistUseCase({
    waitlist: waitlistRepository,
    users: userRepository,
  }),
  submitMaintenanceReport: new SubmitMaintenanceReportUseCase({
    reports: maintenanceReportRepository,
    rooms: roomRepository,
    users: userRepository,
  }),
  resolveMaintenanceReport: new ResolveMaintenanceReportUseCase({
    reports: maintenanceReportRepository,
    rooms: roomRepository,
    users: userRepository,
  }),
  runAssistant: new RunAssistantUseCase({
    ai: aiService,
    rooms: roomRepository,
    bookings: bookingRepository,
    users: userRepository,
    policies: policyRepository,
  }),
};

export function areRepositoriesHydrated(): boolean {
  return managedRepositories.every((repo) => repo.hasHydrated());
}

export function subscribeRepositoriesHydration(listener: () => void): () => void {
  const unsubscribers = managedRepositories.map((repo) => repo.onFinishHydration(listener));
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

let inflightRehydrate: Promise<void> | null = null;
let pendingRehydrate = false;

export async function rehydrateRepositories(): Promise<void> {
  if (inflightRehydrate) {
    pendingRehydrate = true;
    return inflightRehydrate;
  }

  const run = async () => {
    do {
      pendingRehydrate = false;
      await Promise.allSettled([
        outboxRepositoryInstance.rehydrate(),
        ...managedRepositories.map((repo) => repo.rehydrate()),
      ]);
    } while (pendingRehydrate);
  };

  inflightRehydrate = run().finally(() => {
    inflightRehydrate = null;
  });
  return inflightRehydrate;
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

/**
 * Listens for connectivity changes via NetInfo and flushes pending outbox mutations
 * whenever the device comes back online, with periodic backoff retries while items remain queued.
 */
export function startConnectivitySync(): () => void {
  const unsubscribe = connectivityServiceInstance.subscribe((online) => {
    if (online) {
      void syncOutboxUseCase.execute();
    }
  });

  const retryTimer = setInterval(() => {
    const hasPending = outboxRepositoryInstance
      .getSnapshot()
      .mutations.some((m) => m.status === 'pending');
    if (hasPending) {
      void syncOutboxUseCase.execute();
    }
  }, 5_000);

  return () => {
    unsubscribe();
    clearInterval(retryTimer);
  };
}

if (isSupabaseBackend) {
  let lastAuthUserId: string | null | undefined;
  // Kick off initial hydration immediately so App.tsx never stalls waiting for auth events.
  void rehydrateRepositories();
  authService.onAuthStateChange((userId) => {
    // Never invoke Supabase client queries synchronously inside onAuthStateChange (supabase-js v2 auth lock).
    setTimeout(() => {
      if (userId === lastAuthUserId && userId === null) return;
      lastAuthUserId = userId;
      void bookingRepository.setSession(userId ? { userId } : null);
      void rehydrateRepositories();
    }, 0);
  });
}
