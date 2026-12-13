import { create } from 'zustand';

import type { ResolveReportResult, SubmitReportResult } from '../../application/useCases';
import { repositories, useCases } from '../../di/container';
import type { MaintenanceReport } from '../../domain/types';

interface MaintenanceReportState {
  reports: MaintenanceReport[];
  submitReport: (input: {
    userId: string | null;
    roomId: string;
    description: string;
    photoUrl?: string;
  }) => Promise<SubmitReportResult>;
  resolveReport: (input: { userId: string | null; reportId: string }) => Promise<ResolveReportResult>;
}

const initial = repositories.maintenanceReports.getSnapshot();

export const useMaintenanceReportStore = create<MaintenanceReportState>()(() => ({
  reports: initial.reports,

  submitReport: (input) => useCases.submitMaintenanceReport.execute(input),

  resolveReport: (input) => useCases.resolveMaintenanceReport.execute(input),
}));

repositories.maintenanceReports.subscribe((snapshot) => {
  useMaintenanceReportStore.setState({ reports: snapshot.reports });
});
