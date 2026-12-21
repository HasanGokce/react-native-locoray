import { Location, LocationScope, LocationUpdatesHandle, type LocationProfile } from 'expo-location/next';
import * as TaskManager from 'expo-task-manager';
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
  /** The task reported an error since its last start, or since this process began. */
  let broken = false;

  /** The profile the task is registered with, also by an earlier process. */
  const registeredProfile = async (): Promise<unknown> => {
    if (!await updates.hasStarted()) return undefined;
    return (await TaskManager.getTaskOptionsAsync<{ profile?: unknown } | null>(POSITION_TASK))?.profile;
  };

  const stop = async () => {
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
    // may not be granted there (unverified). Leave a healthy delivery alone, also one from an
    // earlier process: Expo registers saved tasks again at launch, which starts their updates.
    if (platform === 'ios' && !broken && await registeredProfile() === profile) return;

    // Expo applies a profile only when a delivery starts.
    await stop();
    if (platform === 'android' && (await Location.getBackgroundPermissions()).scope !== LocationScope.ALWAYS) {
      // The task needs the background permission. Without it, track while the app is visible.
      watch(profile);
      return;
    }
    broken = false;
    await updates.withProfile(profile).start();
  };

  return {
    startPositions: (request) => inOrder(() => start(request)),
    stopPositions: () => inOrder(stop),
    // On iOS every error ends Expo's updates while the task stays registered (read in its
    // source, unverified). On Android they go on.
    isDeliveringPositions: () => inOrder(async () => watcher !== undefined
      || (!(platform === 'ios' && broken) && await updates.hasStarted())),
    failed: () => { broken = true; },
  };
}
