import { trackingStatuses, type Configuration, type NativePort, type PermissionKind, type TrackerState, type TrackingStatus } from './contracts.js';
import { normalizeConfiguration } from './configuration.js';

// A TypeScript interface does not validate values crossing the native bridge.
function validateState(value: unknown): TrackerState {
  if (value === null || typeof value !== 'object') throw new TypeError('Invalid native tracker state');
  const state = value as Record<string, unknown>;
  if (typeof state.status !== 'string' || !trackingStatuses.includes(state.status as TrackingStatus) ||
      typeof state.updatedAt !== 'number' || !Number.isFinite(state.updatedAt) || state.updatedAt < 0) {
    throw new TypeError('Invalid native tracker state');
  }
  return { status: state.status as TrackingStatus, updatedAt: state.updatedAt };
}

/** Serializes native mutations. A failed command never poisons subsequent commands. */
export function createTracker(native: NativePort) {
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = tail.then(operation);
    tail = result.catch(() => undefined);
    return result;
  };
  const stateCommand = (operation: () => Promise<unknown>) =>
    enqueue(async () => validateState(await operation()));
  const limit = (value: number) => {
    if (!Number.isInteger(value) || value < 1 || value > 1000) throw new RangeError('limit must be an integer between 1 and 1000');
    return value;
  };
  return {
    configure(config: Configuration = {}) {
      // Snapshot caller-owned configuration before enqueueing.
      const normalized = normalizeConfiguration(config);
      return stateCommand(() => native.configure(normalized));
    },
    requestPermission(kind: PermissionKind) {
      if (!['location', 'backgroundLocation', 'notifications'].includes(kind)) throw new TypeError('Unknown permission kind');
      return enqueue(() => native.requestPermission(kind));
    },
    getPermissions: () => enqueue(() => native.getPermissions()),
    start: () => stateCommand(() => native.start()),
    stop: () => stateCommand(() => native.stop()),
    getState: () => stateCommand(() => native.getState()),
    getLocations: (count = 100) => { const value = limit(count); return enqueue(() => native.getLocations(value)); },
    clearLocations: () => enqueue(() => native.clearLocations()),
    getHistory: (count = 100) => { const value = limit(count); return enqueue(() => native.getHistory(value)); },
    onLifecycle: (callback: (record: import('./contracts.js').LifecycleRecord) => void) => native.addListener('onLifecycle', callback),
    onLocation: (callback: (record: import('./contracts.js').LocationRecord) => void) => native.addListener('onLocation', callback),
  };
}
