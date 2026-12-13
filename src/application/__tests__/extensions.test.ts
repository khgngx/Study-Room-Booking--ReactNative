import { BOOKING_HORIZON_DAYS } from '../../domain/conflict';
import { buildWeeklyDateKeys, normalizeGroupMembers } from '../../domain/recurrence';
import type { MaintenanceReportRepository } from '../../domain/repositories';
import { addDays, toDateKey } from '../../domain/time';
import type { MaintenanceReport } from '../../domain/types';
import { CreateBookingUseCase } from '../useCases/createBooking';
import { CreateRecurringBookingUseCase } from '../useCases/createRecurringBooking';
import {
  ResolveMaintenanceReportUseCase,
  SubmitMaintenanceReportUseCase,
} from '../useCases/maintenanceReport';
import {
  FakeReminderService,
  InMemoryBookingRepository,
  InMemoryPolicyRepository,
  InMemoryRoomRepository,
  InMemoryUserRepository,
} from './fixtures';

class MemoryReportRepository implements MaintenanceReportRepository {
  items: MaintenanceReport[] = [];

  async getAll(): Promise<MaintenanceReport[]> {
    return [...this.items];
  }

  async add(report: MaintenanceReport): Promise<void> {
    this.items = [report, ...this.items];
  }

  async update(id: string, changes: Partial<MaintenanceReport>): Promise<MaintenanceReport | undefined> {
    let updated: MaintenanceReport | undefined;
    this.items = this.items.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    return updated;
  }
}

describe('Phase 7 extensions: recurring bookings, group members, and maintenance reports', () => {
  const now = new Date(2026, 11, 14, 7, 0);

  it('normalizes group members and builds weekly occurrence dates', () => {
    expect(normalizeGroupMembers(' 23IT002, 23it002 ; 23IT003\n ')).toEqual(['23IT002', '23IT003']);
    expect(buildWeeklyDateKeys('2026-12-15', 2)).toEqual(['2026-12-15', '2026-12-22']);
  });

  it('creates weekly recurring group bookings and reports out-of-horizon weeks as skipped', async () => {
    const bookings = new InMemoryBookingRepository();
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const policies = new InMemoryPolicyRepository();
    const reminders = new FakeReminderService();

    const createBooking = new CreateBookingUseCase({
      bookings,
      rooms,
      users,
      policies,
      reminders,
      now: () => now,
    });
    const recurring = new CreateRecurringBookingUseCase(createBooking, () => 'series-1');

    const startDateKey = toDateKey(addDays(now, BOOKING_HORIZON_DAYS - 8));
    const result = await recurring.execute({
      userId: 'student-1',
      roomId: 'room-a',
      startDateKey,
      slot: { startMinutes: 450, endMinutes: 570 },
      weeks: 3,
      groupMembers: ['23IT002', '23IT003'],
    });

    // Weeks 1 & 2 fall within BOOKING_HORIZON_DAYS; week 3 (+14 days) exceeds horizon and is skipped.
    expect(result.created).toHaveLength(2);
    expect(result.created[0].groupMembers).toEqual(['23IT002', '23IT003']);
    expect(result.created[0].recurrenceGroupId).toBe('series-1');
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0].reason).toBe('too_far');
  });

  it('submits a room issue report with photo and enforces building permissions on resolve', async () => {
    const reports = new MemoryReportRepository();
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const submit = new SubmitMaintenanceReportUseCase({
      reports,
      rooms,
      users,
      now: () => now,
      createId: () => 'rep-1',
    });
    const resolve = new ResolveMaintenanceReportUseCase({ reports, rooms, users, now: () => now });

    expect(await submit.execute({ userId: 'student-1', roomId: 'room-a', description: 'hi' })).toEqual({
      ok: false,
      reason: 'invalid_description',
    });

    const created = await submit.execute({
      userId: 'student-1',
      roomId: 'room-a',
      description: 'Máy chiếu mất tín hiệu HDMI',
      photoUrl: 'https://demo.supabase.co/storage/v1/object/public/issue-photos/1.jpg',
    });
    expect(created.ok).toBe(true);

    // Student cannot resolve reports; lab_staff assigned to A/B can.
    expect(await resolve.execute({ userId: 'student-1', reportId: 'rep-1' })).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    const resolved = await resolve.execute({ userId: 'staff-1', reportId: 'rep-1' });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(resolved.report.status).toBe('resolved');
  });
});
