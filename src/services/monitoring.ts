import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { ComponentType } from 'react';

interface SentryLike {
  init: (options: { dsn: string; tracesSampleRate: number; enableAutoSessionTracking: boolean }) => void;
  captureException: (error: unknown, hint?: { extra?: Record<string, unknown> }) => void;
  wrap: <P extends Record<string, unknown>>(component: ComponentType<P>) => ComponentType<P>;
}

let sentryModule: SentryLike | null = null;
let initialized = false;

function isExpoGo(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

function loadSentry(): SentryLike | null {
  if (sentryModule) return sentryModule;
  try {
    // Lazy-require so Expo Go never loads the unbundled native @sentry/react-native module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sentryModule = require('@sentry/react-native') as SentryLike;
    return sentryModule;
  } catch {
    return null;
  }
}

/**
 * Initializes Sentry crash reporting when EXPO_PUBLIC_SENTRY_DSN is configured and
 * the app is not running inside Expo Go (which does not bundle Sentry's native module).
 */
export function initMonitoring(): void {
  if (initialized || isExpoGo()) return;
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;

  const sentry = loadSentry();
  if (!sentry) return;

  sentry.init({
    dsn,
    tracesSampleRate: 0.2,
    enableAutoSessionTracking: true,
  });
  initialized = true;
}

export function captureError(error: unknown, context?: Record<string, unknown>): void {
  if (!initialized || !sentryModule) return;
  sentryModule.captureException(error, context ? { extra: context } : undefined);
}

export function wrapRootComponent<P extends Record<string, unknown>>(
  component: ComponentType<P>,
): ComponentType<P> {
  if (!initialized || !sentryModule) return component;
  return sentryModule.wrap(component);
}
