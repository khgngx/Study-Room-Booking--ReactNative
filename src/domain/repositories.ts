import type { Booking, Policy, Room, User } from './types';

export interface BookingSession {
  userId: string;
}

export type RoomDraft = Omit<Room, 'id'>;

export interface BookingRepository {
  getAll(): Promise<Booking[]>;
  findById(id: string): Promise<Booking | undefined>;
  add(booking: Booking): Promise<void>;
  update(id: string, changes: Partial<Booking>): Promise<Booking | undefined>;
  saveAll(bookings: Booking[]): Promise<void>;
  getSession(): Promise<BookingSession | null>;
  setSession(session: BookingSession | null): Promise<void>;
}

export interface RoomRepository {
  getAll(): Promise<Room[]>;
  findById(id: string): Promise<Room | undefined>;
  add(room: Room): Promise<void>;
  update(id: string, changes: Partial<Room>): Promise<Room | undefined>;
  remove(id: string): Promise<void>;
}

export interface UserRepository {
  getAll(): Promise<User[]>;
  findById(id: string): Promise<User | undefined>;
  findByEmail(email: string): Promise<User | undefined>;
  add(user: User): Promise<void>;
  update(id: string, changes: Partial<User>): Promise<User | undefined>;
}

export interface PolicyRepository {
  get(): Promise<Policy>;
  update(changes: Partial<Policy>): Promise<Policy>;
}

export interface ReminderService {
  scheduleCheckInReminder(
    booking: Pick<Booking, 'id' | 'dateKey' | 'startMinutes' | 'endMinutes'>,
    room: Pick<Room, 'code'>,
    minutesBefore: number,
  ): Promise<string | null>;
  cancelReminder(notificationId: string | undefined): Promise<void>;
}
