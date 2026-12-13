import { addDays, dateFromKey, toDateKey } from './time';

export const MAX_WEEKLY_OCCURRENCES = 4;
export const MAX_GROUP_MEMBERS = 10;

/**
 * Builds `weeks` consecutive weekly date keys starting from `startDateKey` (clamped to 1..4 weeks).
 */
export function buildWeeklyDateKeys(startDateKey: string, weeks: number): string[] {
  const count = Math.max(1, Math.min(MAX_WEEKLY_OCCURRENCES, Math.floor(weeks)));
  const start = dateFromKey(startDateKey, 0);
  return Array.from({ length: count }, (_, index) => toDateKey(addDays(start, index * 7)));
}

/**
 * Parses comma-separated or array group member identifiers (student IDs / emails),
 * trims whitespace, removes empty & duplicate entries, and caps at `MAX_GROUP_MEMBERS`.
 */
export function normalizeGroupMembers(input: string | string[] | undefined): string[] {
  if (!input) return [];
  const raw = Array.isArray(input) ? input : input.split(/[,;\n]/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= MAX_GROUP_MEMBERS) break;
  }
  return result;
}
