import { requireOptionalNativeModule } from 'expo';
import type { DebugNotification, Engine } from '../engine.js';
import { createUuid } from './uuid.js';

type Notifications = typeof import('expo-notifications');

const CHANNEL = 'locoray-debug';
const TIMEOUT_MS = 3000;

/**
 * `expo-notifications` is optional. Metro accepts a missing package only when `require` stands
 * directly inside a `try` block, so keep this shape. Its native part is checked first: Metro
 * reports a package that throws while it loads as a fatal error, which no `catch` here can stop.
 */
function loadPackage(): Notifications | null {
  if (requireOptionalNativeModule('ExpoNotificationScheduler') === null) return null;
  try {
    return (require('expo-notifications') as Notifications | undefined) ?? null;
  } catch {
    return null;
  }
}

/** An OS background task is kept open for a notification, so it must not take long. */
async function inTime(work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error('no answer within 3 seconds')); }, TIMEOUT_MS);
  });
  try {
    await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Notifications for `debug`. Nothing is loaded before the first call. */
export function createDebugNotifications(
  platform: Engine['platform'], log: Engine['log'],
): Pick<Engine, 'notify'> & { requestPermission(): Promise<void> } {
  /** `undefined`: not tried yet. */
  let loaded: Notifications | null | undefined;
  let channel: Promise<unknown> | undefined;

  const load = (): Notifications | null => {
    if (loaded === undefined) {
      loaded = loadPackage();
      if (loaded === null) {
        log('error', '`debug` needs expo-notifications: run `bunx expo install expo-notifications` and rebuild the app');
      }
    }
    return loaded;
  };

  const post = async (notifications: Notifications, { title, text, replaces }: DebugNotification) => {
    if (platform === 'android') {
      channel ??= notifications.setNotificationChannelAsync(CHANNEL, {
        name: 'Locoray debug', importance: notifications.AndroidImportance.DEFAULT,
        sound: null, enableVibrate: false, showBadge: false,
      });
      try {
        await channel;
      } catch (error) {
        channel = undefined;
        throw error;
      }
    }
    await notifications.scheduleNotificationAsync({
      identifier: `locoray-debug-${replaces ?? createUuid()}`,
      // iOS: a passive one does not light up the screen.
      content: { title, body: text, sound: false, interruptionLevel: replaces === null ? 'active' : 'passive' },
      trigger: platform === 'android' ? { channelId: CHANNEL } : null,
    });
  };

  return {
    async notify(notification) {
      const notifications = load();
      if (notifications !== null) await inTime(post(notifications, notification));
    },
    async requestPermission() {
      // Without options Expo asks for alerts, badges and sounds. Asking for less would leave an
      // app that sees "granted" without the sounds it expects.
      await load()?.requestPermissionsAsync();
    },
  };
}
