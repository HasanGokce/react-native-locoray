import type {
  DeliveryRequest, Engine, EngineEvent, EngineEventHandler, EnginePosition, EngineStore,
  PositionRequest, Region, RegionGroup, SessionOptions, Support,
} from '../engine.js';
import type { Coords, Location, ProviderState } from '../types.js';

/** What a device keeps when the process dies. Pass one to a second engine for a cold start. */
export interface FakeDevice {
  /** Location JSON in insertion order. */
  rows: string[];
  state: string | null;
  delivery: DeliveryRequest | null;
  regions: Record<RegionGroup, Region[]>;
  activity: boolean;
  session: SessionOptions | null;
  wakeAt: number | null;
  provider: ProviderState;
  powerSave: Support<boolean>;
  ignoringBatteryOptimizations: Support<boolean>;
  bootId: Support<string>;
  motionGranted: boolean;
  now: number;
  uuids: number;
}

export function createFakeDevice(overrides: Partial<FakeDevice> = {}): FakeDevice {
  return {
    rows: [], state: null, delivery: null, regions: { app: [], internal: [] }, activity: false,
    session: null, wakeAt: null,
    provider: { enabled: true, authorization: 'always', precise: true },
    powerSave: { supported: true, value: false },
    ignoringBatteryOptimizations: { supported: true, value: true },
    bootId: { supported: true, value: 'boot-1' },
    motionGranted: true, now: 1_797_868_800_000, uuids: 0,
    ...overrides,
  };
}

export function fakePosition(
  latitude: number, longitude: number, timestamp: number, coords: Partial<Coords> = {},
): EnginePosition {
  return {
    timestamp,
    coords: { latitude, longitude, accuracy: 5, altitude: null, speed: null, heading: null, ...coords },
  };
}

type Operation = Exclude<keyof Engine, 'platform' | 'isDevelopment' | 'store' | 'now' | 'createUuid' | 'log'> | keyof EngineStore;

export interface FakeEngine extends Engine {
  readonly device: FakeDevice;
  /** Every call in order: engine methods, and store methods as `store.<name>`. */
  readonly calls: { name: string; args: unknown[] }[];
  readonly logs: { level: string; message: string }[];
  /** Answers for `getPosition`, used in order; when empty it resolves `null`. */
  readonly positions: (EnginePosition | null | Error)[];
  /** Makes the next call of a method reject. */
  failNext(operation: Operation, error?: Error): void;
  /** Sends an event as the OS would, and waits until the core has finished with it. */
  emit(event: EngineEvent): Promise<void>;
  /** Moves the clock without waking anything, like a suspended process. */
  advance(milliseconds: number): void;
  /** Moves the clock to the requested wake and sends `wake`. Returns false when none is set. */
  fireWake(): Promise<boolean>;
}

export function createFakeEngine(
  options: { platform?: 'ios' | 'android'; isDevelopment?: boolean | undefined; device?: FakeDevice } = {},
): FakeEngine {
  const device = options.device ?? createFakeDevice();
  const calls: FakeEngine['calls'] = [];
  const logs: FakeEngine['logs'] = [];
  const positions: FakeEngine['positions'] = [];
  const failures = new Map<string, Error>();
  let handler: EngineEventHandler | undefined;

  const copy = <T>(value: T): T => structuredClone(value);
  const call = async <T>(name: Operation, args: unknown[], run: () => T, prefix = ''): Promise<T> => {
    calls.push({ name: prefix + name, args: copy(args) });
    // Real engines answer on a later turn of the event loop.
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    const failure = failures.get(name);
    if (failure) {
      failures.delete(name);
      throw failure;
    }
    return run();
  };
  const stored = <T>(name: keyof EngineStore, args: unknown[], run: () => T) => call(name, args, run, 'store.');

  const newestFirst = () => device.rows
    .map((json, index) => ({ json, index, location: JSON.parse(json) as Location }))
    .sort((a, b) => b.location.timestamp - a.location.timestamp || b.index - a.index);

  const store: EngineStore = {
    insertLocation: (location) => stored('insertLocation', [location], () => {
      device.rows.push(JSON.stringify(location));
    }),
    listLocations: (query) => stored('listLocations', [query], () => newestFirst()
      .map((row) => row.location)
      .filter((location) => query.since === undefined || location.timestamp >= query.since)
      .slice(0, query.limit)),
    countLocations: () => stored('countLocations', [], () => device.rows.length),
    deleteLocation: (uuid) => stored('deleteLocation', [uuid], () => {
      device.rows = device.rows.filter((json) => (JSON.parse(json) as Location).uuid !== uuid);
    }),
    deleteAllLocations: () => stored('deleteAllLocations', [], () => { device.rows = []; }),
    pruneLocations: (limits) => stored('pruneLocations', [limits], () => {
      const kept = new Set(newestFirst()
        .filter((row) => row.location.timestamp >= limits.olderThan)
        .slice(0, limits.keep)
        .map((row) => row.index));
      device.rows = device.rows.filter((_, index) => kept.has(index));
    }),
    readState: () => stored('readState', [], () => device.state),
    writeState: (state) => stored('writeState', [state], () => { device.state = state; }),
  };

  const engine: FakeEngine = {
    platform: options.platform ?? 'android',
    isDevelopment: options.isDevelopment ?? true,
    store, device, calls, logs, positions,
    setEventHandler(next) {
      calls.push({ name: 'setEventHandler', args: [] });
      handler = next;
    },
    startPositions: (request) => call('startPositions', [request], () => { device.delivery = copy(request); }),
    stopPositions: () => call('stopPositions', [], () => { device.delivery = null; }),
    isDeliveringPositions: () => call('isDeliveringPositions', [], () => device.delivery !== null),
    getPosition: (request: PositionRequest) => call('getPosition', [request], () => {
      const next = positions.shift() ?? null;
      if (next instanceof Error) throw next;
      return copy(next);
    }),
    setRegions: (group, regions) => call('setRegions', [group, regions], () => {
      // Expo on Android: task name, a slash and the identifier share 100 characters.
      const limit = group === 'app' ? 89 : 84;
      if (engine.platform === 'android' && regions.some(({ identifier }) => identifier.length > limit)) {
        throw new Error('a region identifier is too long');
      }
      device.regions[group] = copy(regions);
    }),
    startActivity: () => call('startActivity', [], () => {
      device.activity = device.motionGranted;
      return device.motionGranted;
    }),
    stopActivity: () => call('stopActivity', [], () => { device.activity = false; }),
    startSession: (session) => call('startSession', [session], () => { device.session = copy(session); }),
    stopSession: () => call('stopSession', [], () => { device.session = null; }),
    setWake: (at) => call('setWake', [at], () => { device.wakeAt = at; }),
    getProviderState: () => call('getProviderState', [], () => copy(device.provider)),
    requestPermission: (kind, rationale) => call('requestPermission', rationale ? [kind, rationale] : [kind], () => undefined),
    isPowerSaveMode: () => call('isPowerSaveMode', [], () => copy(device.powerSave)),
    isIgnoringBatteryOptimizations: () => call('isIgnoringBatteryOptimizations', [], () => copy(device.ignoringBatteryOptimizations)),
    openBatterySettings: () => call('openBatterySettings', [], () => ({ supported: true, value: undefined }) as const),
    getBootId: () => call('getBootId', [], () => copy(device.bootId)),
    notify: (notification) => call('notify', [notification], () => undefined),
    now: () => device.now,
    createUuid: () => `uuid-${++device.uuids}`,
    log: (level, message) => { logs.push({ level, message }); },

    failNext: (operation, error = new Error(`fake ${operation} failure`)) => { failures.set(operation, error); },
    emit: async (event) => {
      if (!handler) throw new Error('no event handler was set');
      await handler(copy(event));
    },
    advance: (milliseconds) => { device.now += milliseconds; },
    fireWake: async () => {
      if (device.wakeAt === null) return false;
      device.now = Math.max(device.now, device.wakeAt);
      device.wakeAt = null;
      await engine.emit({ type: 'wake' });
      return true;
    },
  };
  return engine;
}
