import type { Policy } from '../../domain/types';
import { DEFAULT_POLICY } from '../seed';

export interface PersistedPolicyState {
  policy: Policy;
}

export const POLICY_STORAGE_KEY = 'vku-policy';
export const POLICY_STORAGE_VERSION = 1;
const LEGACY_DAILY_LIMIT = 2;

/** Version 0 shipped a default of 2 bookings a day; students may now hold up to 4. */
export function migratePersistedPolicy(persisted: unknown): PersistedPolicyState {
  const state = persisted as Partial<PersistedPolicyState> | null;
  if (!state?.policy) return { policy: DEFAULT_POLICY };
  if (state.policy.maxBookingsPerDay !== LEGACY_DAILY_LIMIT) return { policy: state.policy };
  return { policy: { ...state.policy, maxBookingsPerDay: DEFAULT_POLICY.maxBookingsPerDay } };
}
