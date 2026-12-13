import { getMaintenanceAccess, getPresence } from '../../domain/permissions';
import type {
  MaintenanceReportRepository,
  RoomRepository,
  UserRepository,
} from '../../domain/repositories';
import type { MaintenanceReport } from '../../domain/types';
import { defaultClock, defaultIdGenerator, type Clock, type IdGenerator } from './types';

export type SubmitReportResult =
  | { ok: true; report: MaintenanceReport }
  | { ok: false; reason: 'unauthenticated' | 'inactive' | 'room_not_found' | 'invalid_description' };

export type ResolveReportResult =
  | { ok: true; report: MaintenanceReport }
  | { ok: false; reason: 'unauthenticated' | 'not_found' | 'forbidden' | 'inactive' | 'out_of_area' };

export interface MaintenanceReportDeps {
  reports: MaintenanceReportRepository;
  rooms: RoomRepository;
  users: UserRepository;
  now?: Clock;
  createId?: IdGenerator;
}

export class SubmitMaintenanceReportUseCase {
  private readonly now: Clock;
  private readonly createId: IdGenerator;

  constructor(private readonly deps: MaintenanceReportDeps) {
    this.now = deps.now ?? defaultClock;
    this.createId = deps.createId ?? defaultIdGenerator;
  }

  async execute(input: {
    userId: string | null;
    roomId: string;
    description: string;
    photoUrl?: string;
  }): Promise<SubmitReportResult> {
    const user = input.userId ? await this.deps.users.findById(input.userId) : undefined;
    if (!user) return { ok: false, reason: 'unauthenticated' };
    if (getPresence(user) === 'inactive') return { ok: false, reason: 'inactive' };

    const room = await this.deps.rooms.findById(input.roomId);
    if (!room) return { ok: false, reason: 'room_not_found' };

    const trimmed = input.description.trim();
    if (trimmed.length < 3) return { ok: false, reason: 'invalid_description' };

    const report: MaintenanceReport = {
      id: this.createId('report'),
      roomId: room.id,
      reporterId: user.id,
      description: trimmed,
      photoUrl: input.photoUrl,
      status: 'open',
      createdAt: this.now().getTime(),
    };
    await this.deps.reports.add(report);
    return { ok: true, report };
  }
}

export class ResolveMaintenanceReportUseCase {
  private readonly now: Clock;

  constructor(private readonly deps: MaintenanceReportDeps) {
    this.now = deps.now ?? defaultClock;
  }

  async execute(input: { userId: string | null; reportId: string }): Promise<ResolveReportResult> {
    const actor = input.userId ? await this.deps.users.findById(input.userId) : undefined;
    if (!actor) return { ok: false, reason: 'unauthenticated' };

    const all = await this.deps.reports.getAll();
    const target = all.find((item) => item.id === input.reportId);
    if (!target) return { ok: false, reason: 'not_found' };

    const room = await this.deps.rooms.findById(target.roomId);
    if (!room) return { ok: false, reason: 'not_found' };

    const access = getMaintenanceAccess(actor, room);
    if (access !== 'allowed') return { ok: false, reason: access };

    const updated = await this.deps.reports.update(target.id, {
      status: 'resolved',
      resolvedAt: this.now().getTime(),
    });
    if (!updated) return { ok: false, reason: 'not_found' };
    return { ok: true, report: updated };
  }
}
