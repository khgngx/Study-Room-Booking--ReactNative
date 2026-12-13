import type { OutboxMutation } from './outbox';
import type { Booking, MaintenanceReport, Policy, Room, User, WaitlistEntry } from './types';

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

export type AuthFailureReason =
  | 'invalid_credentials'
  | 'email_taken'
  | 'weak_password'
  | 'network_error'
  | 'unknown';

export type AuthResult = { ok: true; user: User } | { ok: false; reason: AuthFailureReason; message?: string };

export interface SignUpStudentInput {
  name: string;
  email: string;
  password: string;
  studentId?: string;
}

export interface AuthService {
  signInWithPassword(email: string, password: string): Promise<AuthResult>;
  signUpStudent(input: SignUpStudentInput): Promise<AuthResult>;
  signOut(): Promise<void>;
  getCurrentUserId(): Promise<string | null>;
  onAuthStateChange(listener: (userId: string | null) => void): () => void;
}

export interface OutboxRepository {
  getAll(): Promise<OutboxMutation[]>;
  enqueue(mutation: OutboxMutation): Promise<void>;
  update(id: string, changes: Partial<OutboxMutation>): Promise<OutboxMutation | undefined>;
  remove(id: string): Promise<void>;
}

export interface ConnectivityService {
  isOnline(): Promise<boolean>;
  subscribe(listener: (online: boolean) => void): () => void;
}

export interface WaitlistRepository {
  getAll(): Promise<WaitlistEntry[]>;
  add(entry: WaitlistEntry): Promise<void>;
  update(id: string, changes: Partial<WaitlistEntry>): Promise<WaitlistEntry | undefined>;
}

export interface MaintenanceReportRepository {
  getAll(): Promise<MaintenanceReport[]>;
  add(report: MaintenanceReport): Promise<void>;
  update(id: string, changes: Partial<MaintenanceReport>): Promise<MaintenanceReport | undefined>;
}
