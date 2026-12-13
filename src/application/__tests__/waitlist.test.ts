import type { WaitlistRepository } from '../../domain/repositories';
import type { WaitlistEntry } from '../../domain/types';
import { JoinWaitlistUseCase, LeaveWaitlistUseCase } from '../useCases/waitlist';
import { InMemoryRoomRepository, InMemoryUserRepository } from './fixtures';

class MemoryWaitlistRepository implements WaitlistRepository {
  entries: WaitlistEntry[] = [];

  async getAll(): Promise<WaitlistEntry[]> {
    return [...this.entries];
  }

  async add(entry: WaitlistEntry): Promise<void> {
    this.entries.push(entry);
  }

  async update(id: string, changes: Partial<WaitlistEntry>): Promise<WaitlistEntry | undefined> {
    let updated: WaitlistEntry | undefined;
    this.entries = this.entries.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    return updated;
  }
}

describe('Waitlist use cases', () => {
  it('allows an active student to join a full slot waitlist once and leave it', async () => {
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const waitlist = new MemoryWaitlistRepository();
    const join = new JoinWaitlistUseCase({ waitlist, rooms, users, now: () => new Date(1_000), createId: () => 'wl-1' });
    const leave = new LeaveWaitlistUseCase({ waitlist, users });

    const first = await join.execute({
      userId: 'student-1',
      roomId: 'room-a',
      dateKey: '2026-12-20',
      slot: { startMinutes: 450, endMinutes: 570 },
    });
    expect(first.ok).toBe(true);
    expect(await waitlist.getAll()).toHaveLength(1);

    const dup = await join.execute({
      userId: 'student-1',
      roomId: 'room-a',
      dateKey: '2026-12-20',
      slot: { startMinutes: 450, endMinutes: 570 },
    });
    expect(dup).toEqual({ ok: false, reason: 'already_waiting' });

    const wrongUser = await leave.execute({ userId: 'student-2', entryId: 'wl-1' });
    expect(wrongUser).toEqual({ ok: false, reason: 'forbidden' });

    const left = await leave.execute({ userId: 'student-1', entryId: 'wl-1' });
    expect(left).toEqual({ ok: true });
    expect((await waitlist.getAll())[0].status).toBe('cancelled');
  });

  it('rejects non-students, inactive users, and rooms under maintenance', async () => {
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const waitlist = new MemoryWaitlistRepository();
    const join = new JoinWaitlistUseCase({ waitlist, rooms, users });

    expect(
      await join.execute({
        userId: 'staff-1',
        roomId: 'room-a',
        dateKey: '2026-12-20',
        slot: { startMinutes: 450, endMinutes: 570 },
      }),
    ).toEqual({ ok: false, reason: 'forbidden' });

    await users.update('student-1', { presence: 'inactive' });
    expect(
      await join.execute({
        userId: 'student-1',
        roomId: 'room-a',
        dateKey: '2026-12-20',
        slot: { startMinutes: 450, endMinutes: 570 },
      }),
    ).toEqual({ ok: false, reason: 'inactive' });

    await users.update('student-1', { presence: 'online' });
    expect(
      await join.execute({
        userId: 'student-1',
        roomId: 'room-maint',
        dateKey: '2026-12-20',
        slot: { startMinutes: 450, endMinutes: 570 },
      }),
    ).toEqual({ ok: false, reason: 'maintenance' });
  });
});
