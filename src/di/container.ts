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
import { ExpoReminderService } from '../data/services/ExpoReminderService';

const bookingRepository = new AsyncStorageBookingRepository();
const roomRepository = new AsyncStorageRoomRepository();
const userRepository = new AsyncStorageUserRepository();
const policyRepository = new AsyncStoragePolicyRepository();
const reminderService = new ExpoReminderService();

const managedRepositories = [bookingRepository, roomRepository, userRepository, policyRepository] as const;

export const repositories = {
  bookings: bookingRepository,
  rooms: roomRepository,
  users: userRepository,
  policies: policyRepository,
};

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
