import { AlreadySyncedError, BookingConflictError, PermissionDeniedError } from '../../domain/errors';

export interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string;
}

export const PG_EXCLUSION_VIOLATION = '23P01';
export const PG_INSUFFICIENT_PRIVILEGE = '42501';
export const PG_UNIQUE_VIOLATION = '23505';

export function isExclusionViolation(error: PostgrestLikeError | null | undefined): boolean {
  return error?.code === PG_EXCLUSION_VIOLATION;
}

export function isPermissionDenied(error: PostgrestLikeError | null | undefined): boolean {
  return error?.code === PG_INSUFFICIENT_PRIVILEGE;
}

export function isUniqueViolation(error: PostgrestLikeError | null | undefined): boolean {
  return error?.code === PG_UNIQUE_VIOLATION;
}

export function toDomainError(error: PostgrestLikeError): Error {
  if (isExclusionViolation(error)) {
    return new BookingConflictError(error.message);
  }
  if (isPermissionDenied(error)) {
    return new PermissionDeniedError(error.message);
  }
  if (isUniqueViolation(error)) {
    return new AlreadySyncedError(error.message);
  }
  return new Error(error.message ?? 'Supabase operation failed');
}
