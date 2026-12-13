import type {
  BookingRepository,
  BookingSession,
  PolicyRepository,
  ReminderService,
  RoomRepository,
  UserRepository,
} from '../../domain/repositories';
import type { Booking, Policy, Room, User } from '../../domain/types';

export const SAMPLE_POLICY: Policy = {
  openingWindows: [
    { start: '07:30', end: '11:30' },
    { start: '13:00', end: '21:00' },
  ],
  slotMinutes: 120,
  maxBookingsPerDay: 4,
  reminderMinutes: 15,
};

export const SAMPLE_ROOMS: Room[] = [
  {
    id: 'room-a',
    code: 'A-101',
    name: 'Phòng học nhóm A',
    type: 'study',
    building: 'A',
    floor: 1,
    capacity: 6,
    equipment: ['whiteboard', 'ac'],
    imageUrl: 'https://example.com/a.jpg',
    underMaintenance: false,
  },
  {
    id: 'room-b',
    code: 'B-201',
    name: 'Phòng hội thảo B',
    type: 'seminar',
    building: 'B',
    floor: 2,
    capacity: 10,
    equipment: ['projector'],
    imageUrl: 'https://example.com/b.jpg',
    underMaintenance: false,
  },
  {
    id: 'room-v',
    code: 'V-301',
    name: 'Lab AI',
    type: 'lab',
    building: 'V',
    floor: 3,
    capacity: 20,
    equipment: ['high_spec_pc', 'ac'],
    imageUrl: 'https://example.com/v.jpg',
    underMaintenance: false,
  },
  {
    id: 'room-maint',
    code: 'C-402',
    name: 'Phòng bảo trì',
    type: 'study',
    building: 'C',
    floor: 4,
    capacity: 4,
    equipment: ['whiteboard'],
    imageUrl: 'https://example.com/c.jpg',
    underMaintenance: true,
    maintenanceNote: 'Đang sửa điều hoà',
  },
];

export const SAMPLE_USERS: User[] = [
  { id: 'student-1', name: 'Nguyễn Văn An', email: 'sv1@vku.udn.vn', password: '123', role: 'student', studentId: '23IT001' },
  { id: 'student-2', name: 'Trần Thị Bình', email: 'sv2@vku.udn.vn', password: '123', role: 'student', studentId: '23IT002' },
  { id: 'staff-1', name: 'Lê Minh Cường', email: 'staff@vku.udn.vn', password: '123', role: 'lab_staff', assignedBuildings: ['A', 'B'] },
  { id: 'manager-1', name: 'Phạm Thu Dung', email: 'manager@vku.udn.vn', password: '123', role: 'facility_manager' },
];

export class InMemoryBookingRepository implements BookingRepository {
  private items: Booking[];
  private session: BookingSession | null;

  constructor(initialBookings: Booking[] = [], initialSession: BookingSession | null = null) {
    this.items = initialBookings.map((item) => ({ ...item }));
    this.session = initialSession ? { ...initialSession } : null;
  }

  async getAll(): Promise<Booking[]> {
    return this.items.map((item) => ({ ...item }));
  }

  async findById(id: string): Promise<Booking | undefined> {
    const found = this.items.find((item) => item.id === id);
    return found ? { ...found } : undefined;
  }

  async add(booking: Booking): Promise<void> {
    this.items = [...this.items, { ...booking }];
  }

  async update(id: string, changes: Partial<Booking>): Promise<Booking | undefined> {
    let updated: Booking | undefined;
    this.items = this.items.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    return updated ? { ...updated } : undefined;
  }

  async saveAll(bookings: Booking[]): Promise<void> {
    this.items = bookings.map((item) => ({ ...item }));
  }

  async getSession(): Promise<BookingSession | null> {
    return this.session ? { ...this.session } : null;
  }

  async setSession(session: BookingSession | null): Promise<void> {
    this.session = session ? { ...session } : null;
  }
}

export class InMemoryRoomRepository implements RoomRepository {
  private items: Room[];

  constructor(initialRooms: Room[] = SAMPLE_ROOMS) {
    this.items = initialRooms.map((item) => ({ ...item, equipment: [...item.equipment] }));
  }

  async getAll(): Promise<Room[]> {
    return this.items.map((item) => ({ ...item, equipment: [...item.equipment] }));
  }

  async findById(id: string): Promise<Room | undefined> {
    const found = this.items.find((item) => item.id === id);
    return found ? { ...found, equipment: [...found.equipment] } : undefined;
  }

  async add(room: Room): Promise<void> {
    this.items = [...this.items, { ...room, equipment: [...room.equipment] }];
  }

  async update(id: string, changes: Partial<Room>): Promise<Room | undefined> {
    let updated: Room | undefined;
    this.items = this.items.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    return updated ? { ...updated } : undefined;
  }

  async remove(id: string): Promise<void> {
    this.items = this.items.filter((item) => item.id !== id);
  }
}

export class InMemoryUserRepository implements UserRepository {
  private items: User[];

  constructor(initialUsers: User[] = SAMPLE_USERS) {
    this.items = initialUsers.map((item) => ({ ...item }));
  }

  async getAll(): Promise<User[]> {
    return this.items.map((item) => ({ ...item }));
  }

  async findById(id: string): Promise<User | undefined> {
    const found = this.items.find((item) => item.id === id);
    return found ? { ...found } : undefined;
  }

  async findByEmail(email: string): Promise<User | undefined> {
    const normalized = email.trim().toLowerCase();
    const found = this.items.find((item) => item.email === normalized);
    return found ? { ...found } : undefined;
  }

  async add(user: User): Promise<void> {
    this.items = [...this.items, { ...user }];
  }

  async update(id: string, changes: Partial<User>): Promise<User | undefined> {
    let updated: User | undefined;
    this.items = this.items.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    return updated ? { ...updated } : undefined;
  }
}

export class InMemoryPolicyRepository implements PolicyRepository {
  private policy: Policy;

  constructor(initialPolicy: Policy = SAMPLE_POLICY) {
    this.policy = { ...initialPolicy, openingWindows: initialPolicy.openingWindows.map((w) => ({ ...w })) };
  }

  async get(): Promise<Policy> {
    return { ...this.policy, openingWindows: this.policy.openingWindows.map((w) => ({ ...w })) };
  }

  async update(changes: Partial<Policy>): Promise<Policy> {
    this.policy = { ...this.policy, ...changes };
    return this.get();
  }
}

export class FakeReminderService implements ReminderService {
  readonly scheduled: { bookingId: string; roomCode: string; minutesBefore: number; notificationId: string | null }[] = [];
  readonly cancelled: (string | undefined)[] = [];
  private counter = 0;
  nextResult: string | null | undefined = undefined;

  async scheduleCheckInReminder(
    booking: Pick<Booking, 'id' | 'dateKey' | 'startMinutes' | 'endMinutes'>,
    room: Pick<Room, 'code'>,
    minutesBefore: number,
  ): Promise<string | null> {
    const notificationId = this.nextResult !== undefined ? this.nextResult : `notif-${++this.counter}`;
    this.scheduled.push({ bookingId: booking.id, roomCode: room.code, minutesBefore, notificationId });
    return notificationId;
  }

  async cancelReminder(notificationId: string | undefined): Promise<void> {
    this.cancelled.push(notificationId);
  }
}
