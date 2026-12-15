import { create } from 'zustand';

import type {
  CreateBookingResult,
  CreateRecurringBookingResult,
  StaffActionResult,
} from '../../application/useCases';
import { authService, repositories, useCases } from '../../di/container';
import type { MinuteRange } from '../../domain/conflict';
import type { BookingSession } from '../../domain/repositories';
import type { Booking, Presence } from '../../domain/types';

export type { CreateBookingResult, StaffActionResult };

interface BookingState {
  session: BookingSession | null;
  bookings: Booking[];
  signIn: (userId: string) => void;
  signOut: () => void;
  changePresence: (presence: Presence) => Promise<void>;
  /** `slot` is a generated slot or a custom time; both go through the same checks. */
  createBooking: (input: {
    roomId: string;
    dateKey: string;
    slot: MinuteRange;
    groupMembers?: string[];
  }) => Promise<CreateBookingResult>;
  createRecurringBooking: (input: {
    roomId: string;
    startDateKey: string;
    slot: MinuteRange;
    weeks: number;
    groupMembers?: string[];
  }) => Promise<CreateRecurringBookingResult>;
  cancelBooking: (bookingId: string) => Promise<void>;
  checkIn: (bookingId: string) => Promise<StaffActionResult>;
  markNoShow: (bookingId: string) => Promise<StaffActionResult>;
  cancelUpcomingForRoom: (roomId: string) => Promise<void>;
}

const initial = repositories.bookings.getSnapshot();
let syncingFromRepo = false;

export const useBookingStore = create<BookingState>()((_, get) => ({
  session: initial.session,
  bookings: initial.bookings,

  signIn: (userId) => {
    void repositories.bookings.setSession({ userId }).catch(() => undefined);
  },

  signOut: () => {
    void authService.signOut().catch(() => undefined);
    void repositories.bookings.setSession(null).catch(() => undefined);
  },

  changePresence: (presence) =>
    useCases.changePresence.execute({ userId: get().session?.userId ?? null, presence }),

  createBooking: ({ roomId, dateKey, slot, groupMembers }) =>
    useCases.createBooking.execute({
      userId: get().session?.userId ?? null,
      roomId,
      dateKey,
      slot,
      groupMembers,
    }),

  createRecurringBooking: ({ roomId, startDateKey, slot, weeks, groupMembers }) =>
    useCases.createRecurringBooking.execute({
      userId: get().session?.userId ?? null,
      roomId,
      startDateKey,
      slot,
      weeks,
      groupMembers,
    }),

  cancelBooking: async (bookingId) => {
    await useCases.cancelBooking.execute({ userId: get().session?.userId ?? null, bookingId });
  },

  checkIn: (bookingId) =>
    useCases.checkIn.execute({ staffUserId: get().session?.userId ?? null, bookingId }),

  markNoShow: (bookingId) =>
    useCases.markNoShow.execute({ staffUserId: get().session?.userId ?? null, bookingId }),

  cancelUpcomingForRoom: (roomId) => useCases.cancelUpcomingForRoom.execute({ roomId }),
}));

repositories.bookings.subscribe((snapshot) => {
  syncingFromRepo = true;
  try {
    useBookingStore.setState({ session: snapshot.session, bookings: snapshot.bookings });
  } finally {
    syncingFromRepo = false;
  }
});

useBookingStore.subscribe((state, prev) => {
  if (syncingFromRepo) return;
  if (state.bookings === prev.bookings && state.session === prev.session) return;
  void repositories.bookings.replaceSnapshot({ session: state.session, bookings: state.bookings }).catch(() => undefined);
});
