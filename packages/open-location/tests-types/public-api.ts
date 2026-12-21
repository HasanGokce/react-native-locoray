import type {
  Activity, BackgroundEvent, Config, ErrorCode, Geofence, GeofenceEvent, HeartbeatEvent, Location, LocorayApi,
  MotionChangeEvent, ProviderState, State, Subscription,
} from '../src/types.js';
import { LocorayError } from '../src/types.js';

/** Compiled only: the API as `site/` documents it, and the mistakes the types must catch. */

declare const Locoray: LocorayApi;

const config: Required<Config> = {
  desiredAccuracy: 'high', distanceFilter: 50, stopTimeout: 5, stationaryRadius: 150, heartbeatInterval: 900,
  preventSuspend: false, stopOnTerminate: false, startOnBoot: true, maxRecords: 1000, maxDaysToPersist: 3,
  notification: { title: 'Tracking', text: 'Recording your route' },
  backgroundPermissionRationale: { title: 'a', message: 'b', positiveAction: 'c', negativeAction: 'd' },
  logLevel: 'off', debug: 'always',
};
const site: Geofence = { identifier: 'site-12', latitude: 41.01, longitude: 28.97, radius: 200 };

export async function methods(): Promise<void> {
  const state: State = await Locoray.ready(config);
  const flags: [boolean, boolean, number] = [state.enabled, state.isMoving, state.odometer];
  if (!flags[0]) await Locoray.start() satisfies State;
  await Locoray.setConfig({ notification: { title: 'Tracking', text: 'Last update 14:05' } }) satisfies State;
  await Locoray.stop() satisfies State;
  await Locoray.getState() satisfies State;

  await Locoray.getCurrentPosition() satisfies Location;
  await Locoray.getCurrentPosition({
    samples: 3, timeout: 20, maximumAge: 0, persist: true, extras: { reason: 'check-in' },
  }) satisfies Location;
  await Locoray.changePace(true) satisfies void;

  await Locoray.getLocations() satisfies Location[];
  await Locoray.getLocations({ since: 0, limit: 10 }) satisfies Location[];
  await Locoray.getCount() satisfies number;
  await Locoray.destroyLocation('uuid') satisfies void;
  await Locoray.destroyLocations() satisfies void;
  await Locoray.getOdometer() satisfies number;
  await Locoray.resetOdometer() satisfies void;

  await Locoray.addGeofence({ ...site, notifyOnEntry: true, notifyOnExit: false }) satisfies void;
  await Locoray.addGeofences([site]) satisfies void;
  await Locoray.removeGeofence('site-12') satisfies void;
  await Locoray.removeGeofences() satisfies void;
  await Locoray.getGeofences() satisfies Geofence[];

  await Locoray.getProviderState() satisfies ProviderState;
  await Locoray.requestPermission('location') satisfies void;
  await Locoray.requestPermission('backgroundLocation') satisfies void;
  await Locoray.requestPermission('notifications') satisfies void;
  await Locoray.isPowerSaveMode() satisfies boolean;
  await Locoray.isIgnoringBatteryOptimizations() satisfies boolean;
  await Locoray.openBatterySettings() satisfies void;
}

export const subscriptions: Subscription[] = [
  Locoray.onLocation((location) => { location satisfies Location; }),
  Locoray.onMotionChange((event) => { event satisfies MotionChangeEvent; }),
  Locoray.onActivityChange((activity) => { activity satisfies Activity; }),
  Locoray.onProviderChange((provider) => { provider satisfies ProviderState; }),
  Locoray.onHeartbeat((event) => { event satisfies HeartbeatEvent; }),
  Locoray.onGeofence((event) => { event satisfies GeofenceEvent; }),
  Locoray.onEnabledChange((enabled) => { enabled satisfies boolean; }),
  Locoray.onPowerSaveChange((isPowerSaveMode) => { isPowerSaveMode satisfies boolean; }),
];
subscriptions[0]?.remove();

Locoray.defineBackgroundTask(async (event) => {
  switch (event.name) {
    case 'location': event.params.coords.latitude satisfies number; break;
    case 'motionchange': event.params.location.isMoving satisfies boolean; break;
    case 'activitychange': event.params.confidence satisfies number; break;
    case 'providerchange': event.params.authorization satisfies string; break;
    case 'heartbeat': event.params.location.uuid satisfies string; break;
    case 'geofence': event.params.action satisfies 'ENTER' | 'EXIT'; break;
    case 'enabledchange': event.params satisfies boolean; break;
    case 'powersavechange': event.params satisfies boolean; break;
    default: event satisfies never;
  }
});

export const codeOf = (error: unknown): ErrorCode | null => (error instanceof LocorayError ? error.code : null);

export function mistakes(event: BackgroundEvent): void {
  // @ts-expect-error unknown option
  void Locoray.ready({ distance: 5 });
  // @ts-expect-error wrong value
  void Locoray.setConfig({ desiredAccuracy: 'low' });
  // @ts-expect-error both texts are required
  void Locoray.setConfig({ notification: { title: 'only a title' } });
  // @ts-expect-error not a boolean
  void Locoray.changePace('moving');
  // @ts-expect-error `motion` is requested by start()
  void Locoray.requestPermission('motion');
  // @ts-expect-error the radius is missing
  void Locoray.addGeofence({ identifier: 'a', latitude: 1, longitude: 1 });
  // @ts-expect-error not a number
  void Locoray.getCurrentPosition({ timeout: '20' });
  // @ts-expect-error a background task returns a promise
  Locoray.defineBackgroundTask(() => undefined);
  // @ts-expect-error no such event
  Locoray.onSchedule(() => undefined);
  // @ts-expect-error no such event name
  if (event.name === 'http') return;
  // @ts-expect-error params are not known before the name is checked
  void event.params.coords;
}
