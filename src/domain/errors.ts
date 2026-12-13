/** Thrown by a repository when the backend rejects a booking because the room slot is already taken (e.g. Postgres 23P01). */
export class BookingConflictError extends Error {
  readonly code = 'BOOKING_CONFLICT';

  constructor(message = 'The requested booking overlaps an existing active booking.') {
    super(message);
    this.name = 'BookingConflictError';
  }
}

/** Thrown by a repository when the backend rejects an operation due to Row Level Security or missing role privileges (e.g. Postgres 42501). */
export class PermissionDeniedError extends Error {
  readonly code = 'PERMISSION_DENIED';

  constructor(message = 'You do not have permission to perform this action.') {
    super(message);
    this.name = 'PermissionDeniedError';
  }
}

/** Thrown when an idempotent create request matches an already-persisted record (e.g. Postgres 23505 unique_violation). */
export class AlreadySyncedError extends Error {
  readonly code = 'ALREADY_SYNCED';

  constructor(message = 'This operation has already been applied on the server.') {
    super(message);
    this.name = 'AlreadySyncedError';
  }
}
