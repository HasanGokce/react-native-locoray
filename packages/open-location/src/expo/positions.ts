import { Location, LocationScope, LocationUpdatesHandle, type LocationProfile } from 'expo-location/next';
import type { DeliveryRequest, Engine } from '../engine.js';
import { createQueue } from './async.js';
import { profileFor, toPosition } from './mapping.js';
import { POSITION_TASK, type Emit } from './tasks.js';

type Delivery = Pick<Engine, 'startPositions' | 'stopPositions' | 'isDeliveringPositions'> & {
  /** Tells the delivery that its task reported an error, after which it may have ended. */
  failed(): void;
};

export function createDelivery(platform: Engine['platform'], emit: Emit): Delivery {
  const updates = new LocationUpdatesHandle(POSITION_TASK);
  // Stopping and starting are two steps, so overlapping calls must not mix.
  const inOrder = createQueue();
  let watcher: ReturnType<typeof Location.watchPosition> | undefined;
  /** What the task was last started with by this process, while it is believed healthy. */
  let running: LocationProfile | undefined;

  const stop = async () => {
    running = undefined;
    watcher?.dispose();
    watcher = undefined;
    await updates.stop();
  };

  const watch = (profile: LocationProfile) => {
    watcher = Location.watchPosition({
      profile,
      onPosition: (data) => {
        const position = toPosition(data);
        void emit(position
          ? { type: 'position', position }
          : { type: 'error', source: 'position', message: 'Expo sent unreadable position data' });
      },
      onError: (error) => { void emit({ type: 'error', source: 'position', message: error.message }); },
    });
  };

  const start = async (request: DeliveryRequest) => {
    const profile = profileFor(platform, request);
    // On iOS a restart from the background ends the background activity session, and a new one
    // may not be granted there (unverified). Leave a healthy delivery alone.
    if (platform === 'ios' && running === profile && await updates.hasStarted()) return;

    // Expo applies a profile only when a delivery starts.
    await stop();
    if (platform === 'android' && (await Location.getBackgroundPermissions()).scope !== LocationScope.ALWAYS) {
      // The task needs the background permission. Without it, track while the app is visible.
      watch(profile);
      return;
    }
    await updates.withProfile(profile).start();
    running = profile;
  };

  return {
    startPositions: (request) => inOrder(() => start(request)),
    stopPositions: () => inOrder(stop),
    isDeliveringPositions: () => inOrder(async () => watcher !== undefined || await updates.hasStarted()),
    failed: () => { running = undefined; },
  };
}
