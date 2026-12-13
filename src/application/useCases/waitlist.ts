import type { MinuteRange } from '../../domain/conflict';
import { can, getPresence } from '../../domain/permissions';
import type { RoomRepository, UserRepository, WaitlistRepository } from '../../domain/repositories';
import type { WaitlistEntry } from '../../domain/types';
import { defaultClock, defaultIdGenerator, type Clock, type IdGenerator } from './types';

export type JoinWaitlistFailure = 'forbidden' | 'inactive' | 'room_not_found' | 'maintenance' | 'already_waiting';
export type JoinWaitlistResult = { ok: true; entry: WaitlistEntry } | { ok: false; reason: JoinWaitlistFailure };

export type LeaveWaitlistFailure = 'unauthenticated' | 'inactive' | 'not_found' | 'forbidden';
export type LeaveWaitlistResult = { ok: true } | { ok: false; reason: LeaveWaitlistFailure };

export interface JoinWaitlistDeps {
  waitlist: WaitlistRepository;
  rooms: RoomRepository;
  users: UserRepository;
  now?: Clock;
  createId?: IdGenerator;
}

export interface JoinWaitlistInput {
  userId: string | null;
  roomId: string;
  dateKey: string;
  slot: MinuteRange;
}

export class JoinWaitlistUseCase {
  private readonly now: Clock;
  private readonly createId: IdGenerator;

  constructor(private readonly deps: JoinWaitlistDeps) {
    this.now = deps.now ?? defaultClock;
    this.createId = deps.createId ?? defaultIdGenerator;
  }

  async execute({ userId, roomId, dateKey, slot }: JoinWaitlistInput): Promise<JoinWaitlistResult> {
    const user = userId ? await this.deps.users.findById(userId) : undefined;
    if (!user || !can(user.role, 'booking.create')) return { ok: false, reason: 'forbidden' };
    if (getPresence(user) === 'inactive') return { ok: false, reason: 'inactive' };

    const room = await this.deps.rooms.findById(roomId);
    if (!room) return { ok: false, reason: 'room_not_found' };
    if (room.underMaintenance) return { ok: false, reason: 'maintenance' };

    const all = await this.deps.waitlist.getAll();
    const duplicate = all.some(
      (item) =>
        item.status === 'waiting' &&
        item.userId === user.id &&
        item.roomId === roomId &&
        item.dateKey === dateKey &&
        item.startMinutes === slot.startMinutes &&
        item.endMinutes === slot.endMinutes,
    );
    if (duplicate) return { ok: false, reason: 'already_waiting' };

    const entry: WaitlistEntry = {
      id: this.createId('waitlist'),
      roomId,
      userId: user.id,
      dateKey,
      startMinutes: slot.startMinutes,
      endMinutes: slot.endMinutes,
      status: 'waiting',
      createdAt: this.now().getTime(),
    };
    await this.deps.waitlist.add(entry);
    return { ok: true, entry };
  }
}

export interface LeaveWaitlistDeps {
  waitlist: WaitlistRepository;
  users: UserRepository;
}

export class LeaveWaitlistUseCase {
  constructor(private readonly deps: LeaveWaitlistDeps) {}

  async execute({ userId, entryId }: { userId: string | null; entryId: string }): Promise<LeaveWaitlistResult> {
    if (!userId) return { ok: false, reason: 'unauthenticated' };
    const user = await this.deps.users.findById(userId);
    if (!user) return { ok: false, reason: 'unauthenticated' };
    if (getPresence(user) === 'inactive') return { ok: false, reason: 'inactive' };

    const all = await this.deps.waitlist.getAll();
    const target = all.find((item) => item.id === entryId);
    if (!target) return { ok: false, reason: 'not_found' };
    if (target.userId !== user.id) return { ok: false, reason: 'forbidden' };

    await this.deps.waitlist.update(entryId, { status: 'cancelled' });
    return { ok: true };
  }
}
