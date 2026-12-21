import * as Activity from 'expo-location';
import { GeofencingHandle, Location } from 'expo-location/next';
import { deleteDatabaseAsync, openDatabaseAsync } from 'expo-sqlite';
import { AppState, Linking, Platform } from 'react-native';
import type { Engine, EngineEventHandler, RegionGroup, Support } from '../engine.js';
import { messageOf } from './async.js';
import { movingProfile, toPosition } from './mapping.js';
import { createDebugNotifications } from './notifications.js';
import { createRequestPermission, getProviderState } from './permissions.js';
import { createDelivery } from './positions.js';
import { createSession } from './session.js';
import { createExpoStore } from './store.js';
import { ACTIVITY_TASK, REGION_TASKS, defineTasks, type Emit } from './tasks.js';
import { createUuid } from './uuid.js';
import { createWake } from './wake.js';

const DATABASE = 'locoray.db';

const unsupported = (reason: string): Support<never> => ({ supported: false, reason });

/** The engine built on Expo's packages. Expo has no pushed provider or power-save events. */
export function createExpoEngine(): Engine {
  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  let handler: EngineEventHandler | undefined;

  const log: Engine['log'] = (level, message) => {
    if (level === 'error') console.error(`[locoray] ${message}`);
    else console.log(`[locoray] ${message}`);
  };
  const emit: Emit = async (event) => {
    if (event.type === 'error' && event.source === 'position') delivery.failed();
    try {
      await handler?.(event);
    } catch (error) {
      // Handlers promise not to reject. An OS task must end cleanly even if one does.
      log('error', `event handler failed: ${messageOf(error)}`);
    }
  };
  const delivery = createDelivery(platform, emit);
  const regions: Readonly<Record<RegionGroup, GeofencingHandle>> = {
    app: new GeofencingHandle(REGION_TASKS.app),
    internal: new GeofencingHandle(REGION_TASKS.internal),
  };

  const debugNotifications = createDebugNotifications(platform, log);

  const onForeground = async () => {
    try {
      await emit({ type: 'provider', provider: await getProviderState() });
    } catch (error) {
      log('error', `could not read the provider state: ${messageOf(error)}`);
    }
    await emit({ type: 'wake' });
  };

  return {
    platform,
    isDevelopment: typeof __DEV__ !== 'undefined' && __DEV__,
    store: createExpoStore(
      () => openDatabaseAsync(DATABASE), () => deleteDatabaseAsync(DATABASE), (message) => log('error', message),
    ),

    setEventHandler(next) {
      handler = next;
      defineTasks(emit);
      AppState.addEventListener('change', (state) => {
        if (state === 'active') void onForeground();
      });
    },

    startPositions: delivery.startPositions,
    stopPositions: delivery.stopPositions,
    isDeliveringPositions: delivery.isDeliveringPositions,

    async getPosition({ accuracy, timeoutMs, maximumAgeMs }) {
      return toPosition(await Location.getPosition({
        profile: movingProfile(platform, accuracy),
        timeout: timeoutMs / 1000,
        maxCachedAge: maximumAgeMs / 1000,
      }));
    },

    async setRegions(group, wanted) {
      if (wanted.length === 0) await regions[group].stop();
      else await regions[group].start(wanted);
    },

    async startActivity() {
      try {
        if (!(await Activity.getMotionActivityPermissionsAsync()).granted) return false;
        await Activity.startMotionActivityUpdatesAsync(ACTIVITY_TASK);
        return true;
      } catch {
        // No motion hardware, no Google Play services, or motion is switched off in the plugin.
        return false;
      }
    },
    async stopActivity() {
      // Expo rejects when the task is not registered.
      if (await Activity.hasStartedMotionActivityUpdatesAsync(ACTIVITY_TASK)) {
        await Activity.stopMotionActivityUpdatesAsync(ACTIVITY_TASK);
      }
    },

    ...createSession(platform),

    setWake: createWake(emit),

    getProviderState,
    requestPermission: createRequestPermission(platform, debugNotifications.requestPermission),

    isPowerSaveMode: async () => unsupported('Expo cannot read the power-save state; it needs the native module.'),
    isIgnoringBatteryOptimizations: async () => (platform === 'ios'
      ? { supported: true, value: true }
      : unsupported('Expo cannot read the battery optimisation status; it needs the native module.')),
    async openBatterySettings() {
      if (platform === 'android') {
        // The system-wide list, not the app's own page. Unverified on devices.
        await Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
      }
      return { supported: true, value: undefined };
    },
    getBootId: async () => unsupported('Expo cannot identify a device boot; it needs the native module.'),

    notify: debugNotifications.notify,

    now: () => Date.now(),
    createUuid,
    log,
  };
}
