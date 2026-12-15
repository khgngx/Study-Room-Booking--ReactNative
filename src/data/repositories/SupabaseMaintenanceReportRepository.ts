import type { SupabaseClient } from '@supabase/supabase-js';

import type { MaintenanceReport, MaintenanceReportStatus } from '../../domain/types';
import { toDomainError } from '../supabase/errors';
import type { PersistedReportsState } from './AsyncStorageMaintenanceReportRepository';
import { ReactiveBox } from './reactiveBox';
import type { ManagedMaintenanceReportRepository } from './types';

interface DbReportRow {
  id: string;
  room_id: string;
  reporter_id: string;
  description: string;
  photo_url: string | null;
  status: MaintenanceReportStatus;
  created_at: string;
  resolved_at: string | null;
}

function fromRow(row: DbReportRow): MaintenanceReport {
  return {
    id: row.id,
    roomId: row.room_id,
    reporterId: row.reporter_id,
    description: row.description,
    photoUrl: row.photo_url ?? undefined,
    status: row.status,
    createdAt: Date.parse(row.created_at),
    resolvedAt: row.resolved_at ? Date.parse(row.resolved_at) : undefined,
  };
}

const REMOTE_REHYDRATE_TIMEOUT_MS = 4_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Rehydrate timeout')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function upsertReport(reports: MaintenanceReport[], incoming: MaintenanceReport): MaintenanceReport[] {
  const index = reports.findIndex((item) => item.id === incoming.id);
  if (index === -1) return [incoming, ...reports];
  return reports.map((item, i) => (i === index ? incoming : item));
}

export class SupabaseMaintenanceReportRepository implements ManagedMaintenanceReportRepository {
  private readonly box = new ReactiveBox<PersistedReportsState>({ reports: [] });

  constructor(private readonly client: SupabaseClient) {}

  getSnapshot(): PersistedReportsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  subscribe(listener: (state: PersistedReportsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  async replaceSnapshot(next: PersistedReportsState): Promise<void> {
    this.box.setState(next);
  }

  async rehydrate(): Promise<void> {
    try {
      await withTimeout(
        (async () => {
          const { data: sessionData } = await this.client.auth.getSession();
          if (!sessionData.session) {
            this.box.setState({ reports: [] });
            return;
          }
          const { data, error } = await this.client
            .from('maintenance_reports')
            .select('*')
            .order('created_at', { ascending: false });
          if (error) throw toDomainError(error);
          this.box.setState({ reports: ((data ?? []) as DbReportRow[]).map(fromRow) });
        })(),
        REMOTE_REHYDRATE_TIMEOUT_MS,
      );
    } catch {
      // Extensions migration may not have been run yet or request timed out; stay clean.
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    const channel = this.client
      .channel('public:maintenance_reports')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'maintenance_reports' }, (payload) => {
        const current = this.box.getSnapshot();
        if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as Partial<DbReportRow> | null)?.id;
          if (!oldId) return;
          this.box.setState({ reports: current.reports.filter((item) => item.id !== oldId) });
          return;
        }
        const row = payload.new as DbReportRow | null;
        if (!row?.id) return;
        this.box.setState({ reports: upsertReport(current.reports, fromRow(row)) });
      })
      .subscribe();

    return () => {
      void this.client.removeChannel(channel);
    };
  }

  async getAll(): Promise<MaintenanceReport[]> {
    return this.box.getSnapshot().reports;
  }

  async add(report: MaintenanceReport): Promise<void> {
    const { data, error } = await this.client
      .from('maintenance_reports')
      .insert({
        id: report.id,
        room_id: report.roomId,
        reporter_id: report.reporterId,
        description: report.description,
        photo_url: report.photoUrl ?? null,
        status: report.status,
        created_at: new Date(report.createdAt).toISOString(),
        resolved_at: null,
      })
      .select('*')
      .single();

    if (error) throw toDomainError(error);
    this.box.setState({ reports: upsertReport(this.box.getSnapshot().reports, fromRow(data as DbReportRow)) });
  }

  async update(id: string, changes: Partial<MaintenanceReport>): Promise<MaintenanceReport | undefined> {
    const patch: Record<string, unknown> = {};
    if ('status' in changes) patch.status = changes.status;
    if ('resolvedAt' in changes) {
      patch.resolved_at = changes.resolvedAt ? new Date(changes.resolvedAt).toISOString() : null;
    }
    if (Object.keys(patch).length === 0) {
      return this.box.getSnapshot().reports.find((item) => item.id === id);
    }

    const { data, error } = await this.client
      .from('maintenance_reports')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error) throw toDomainError(error);
    const saved = fromRow(data as DbReportRow);
    this.box.setState({ reports: upsertReport(this.box.getSnapshot().reports, saved) });
    return saved;
  }
}
