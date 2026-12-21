import { BackgroundSessionState, Location } from 'expo-location/next';
import { AppState } from 'react-native';
import type { Engine } from '../engine.js';
import { createQueue } from './async.js';

const POLL_MS = 100;
const POLL_LIMIT = 30;

/**
 * Expo's stop resolves before Android has destroyed the service, and a start in that window
 * rejects. Timers run here because the app is visible; without a visible app a start of a
 * stopped service would reject anyway, so there is nothing to wait for.
 */
async function waitUntilSettled(): Promise<void> {
  for (let polls = 0; polls < POLL_LIMIT; polls += 1) {
    if (AppState.currentState !== 'active') return;
    if (Location.getBackgroundSessionStatus().state !== BackgroundSessionState.PENDING) return;
    await new Promise<void>((resolve) => { setTimeout(resolve, POLL_MS); });
  }
}

/** The Android foreground service. iOS has none. */
export function createSession(platform: Engine['platform']): Pick<Engine, 'startSession' | 'stopSession'> {
  if (platform === 'ios') return { startSession: async () => undefined, stopSession: async () => undefined };
  const inOrder = createQueue();
  return {
    startSession: ({ notification, stopOnTerminate }) => inOrder(async () => {
      await waitUntilSettled();
      await Location.ensureBackgroundSessionStarted({
        ...(notification && { notificationTitle: notification.title, notificationBody: notification.text }),
        stopOnTaskRemoved: stopOnTerminate,
      });
    }),
    stopSession: () => inOrder(() => Location.stopBackgroundSession()),
  };
}
