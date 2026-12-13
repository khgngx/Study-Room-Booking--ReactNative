import type { MaintenanceReport } from '../../domain/types';
import { AsyncStorageBox } from '../mappers/storageEnvelope';
import type { ManagedMaintenanceReportRepository } from './types';

export const REPORTS_STORAGE_KEY = 'vku-maintenance-reports';
export const REPORTS_STORAGE_VERSION = 0;

export interface PersistedReportsState {
  reports: MaintenanceReport[];
}

export class AsyncStorageMaintenanceReportRepository implements ManagedMaintenanceReportRepository {
  private readonly box: AsyncStorageBox<PersistedReportsState>;

  constructor() {
    this.box = new AsyncStorageBox<PersistedReportsState>({
      key: REPORTS_STORAGE_KEY,
      version: REPORTS_STORAGE_VERSION,
      initialState: () => ({ reports: [] }),
    });
  }

  getSnapshot(): PersistedReportsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  rehydrate(): Promise<void> {
    return this.box.hydrate();
  }

  subscribe(listener: (state: PersistedReportsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  replaceSnapshot(next: PersistedReportsState): Promise<void> {
    return this.box.setState(next);
  }

  async getAll(): Promise<MaintenanceReport[]> {
    return this.box.getSnapshot().reports;
  }

  async add(report: MaintenanceReport): Promise<void> {
    const current = this.box.getSnapshot();
    await this.box.setState({ reports: [report, ...current.reports] });
  }

  async update(id: string, changes: Partial<MaintenanceReport>): Promise<MaintenanceReport | undefined> {
    const current = this.box.getSnapshot();
    let updated: MaintenanceReport | undefined;
    const reports = current.reports.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    if (!updated) return undefined;
    await this.box.setState({ reports });
    return updated;
  }
}
