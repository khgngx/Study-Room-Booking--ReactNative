import * as Sentry from '@sentry/react-native';

let initialized = false;

/**
 * Initializes Sentry crash reporting when EXPO_PUBLIC_SENTRY_DSN is configured.
 * Safe no-op in local development, CI, and Jest tests without a DSN.
 */
export function initMonitoring(): void {
  if (initialized) return;
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;

  Sentry.init({
    dsn,
    tracesSampleRate: 0.2,
    enableAutoSessionTracking: true,
  });
  initialized = true;
}

export function captureError(error: unknown, context?: Record<string, unknown>): void {
  if (!initialized) return;
  Sentry.captureException(error, context ? { extra: context } : undefined);
}

export const wrapRootComponent = Sentry.wrap;
