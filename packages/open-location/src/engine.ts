import type {
  Activity, BackgroundPermissionRationale, Coords, DesiredAccuracy, Location, LocationQuery,
  LogLevel, NotificationOptions, PermissionKind, ProviderState,
} from './types.js';

/**
 * The only seam between the core and the platform. The core imports nothing from Expo or
 * React Native; an engine imports nothing from the core except this file and the public types.
 */

/** Result of a feature that some engines cannot provide. */
export type Support<T> = { supported: true; value: T } | { supported: false; reason: string };

/** A fix as the platform reported it, before the core decides whether to record it. */
export interface EnginePosition {
  /** Epoch milliseconds, an integer. */
  timestamp: number;
  coords: Coords;
}

export interface Region {
  identifier: string;
  latitude: number;
  longitude: number;
  /** Metres. */
  radius: number;
}

/**
 * `app`: geofences added by the app. `internal`: the one region Locoray keeps for itself.
 * They are registered separately, so replacing one group never disturbs the other.
 */
export type RegionGroup = 'app' | 'internal';

export interface DeliveryRequest {
  /** `moving`: steady positions. `stationary`: as little work as the platform allows. */
  pace: 'moving' | 'stationary';
  accuracy: DesiredAccuracy;
  /** iOS, only meaningful while stationary: keep the process awake (`preventSuspend`). Expo's engine has no profile for it yet. */
  keepAwake: boolean;
}

export interface PositionRequest {
  accuracy: DesiredAccuracy;
  /** How long the platform may take, in milliseconds. */
  timeoutMs: number;
  /** A cached fix this young is acceptable, in milliseconds. */
  maximumAgeMs: number;
}

export interface SessionOptions {
  /** Android foreground-service notification. Absent: the platform default text. */
  notification?: NotificationOptions;
  stopOnTerminate: boolean;
}

/**
 * Everything the platform tells the core.
 *
 * `geofence` repeats: platforms resend the current state after every registration and
 * relaunch, so the core must compare with the last known state.
 * `wake` only means "the process is running now": it may be early, late or repeated.
 */
export type EngineEvent =
  | { type: 'position'; position: EnginePosition }
  | { type: 'geofence'; group: RegionGroup; identifier: string; inside: boolean; timestamp: number }
  | { type: 'activity'; activity: Activity; timestamp: number }
  | { type: 'provider'; provider: ProviderState }
  | { type: 'powersave'; enabled: boolean }
  | { type: 'wake' }
  | { type: 'error'; source: 'position' | 'geofence' | 'activity' | 'wake'; message: string };

/**
 * Resolves when the event is stored and delivered. The engine must keep its OS background
 * task open until then. It never rejects.
 */
export type EngineEventHandler = (event: EngineEvent) => Promise<void>;

/** For the developer (`debug`), without sound. */
export interface DebugNotification {
  title: string;
  text: string;
  /** Takes the place of the last one with the same key. `null`: stands alone. */
  replaces: string | null;
}

/** Durable storage. Every method is atomic, and a resolved write survives a process kill. */
export interface EngineStore {
  insertLocation(location: Location): Promise<void>;
  /** Newest `timestamp` first; equal timestamps: last inserted first. `since` is inclusive. */
  listLocations(query: LocationQuery): Promise<Location[]>;
  countLocations(): Promise<number>;
  /** No error when the uuid is unknown. */
  deleteLocation(uuid: string): Promise<void>;
  deleteAllLocations(): Promise<void>;
  /**
   * Deletes every location with `timestamp < olderThan`, then the oldest ones (the reverse
   * of the list order) until at most `keep` remain.
   */
  pruneLocations(limits: { olderThan: number; keep: number }): Promise<void>;
  /** The core's state as one opaque string, or `null` when none was ever written. */
  readState(): Promise<string | null>;
  writeState(state: string): Promise<void>;
}

export interface Engine {
  readonly platform: 'ios' | 'android';
  /** `false` for a release build, and when the engine cannot tell. */
  readonly isDevelopment: boolean;
  readonly store: EngineStore;

  /**
   * Called once, synchronously, when the JavaScript bundle loads: OS events can arrive as
   * soon as the bundle has finished loading.
   */
  setEventHandler(handler: EngineEventHandler): void;

  /** Starts background position delivery, or replaces the running request. */
  startPositions(request: DeliveryRequest): Promise<void>;
  stopPositions(): Promise<void>;
  /** Whether delivery is registered with the OS, also from an earlier process. */
  isDeliveringPositions(): Promise<boolean>;

  /**
   * One position. May resolve with a last known position that is older than asked for when
   * no new fix arrived in time, so the caller checks `timestamp`. `null`: none at all.
   */
  getPosition(request: PositionRequest): Promise<EnginePosition | null>;

  /** Replaces all regions of one group. An empty list stops monitoring that group. */
  setRegions(group: RegionGroup, regions: Region[]): Promise<void>;

  /** `false` when the motion permission is missing or activity is unavailable; not an error. */
  startActivity(): Promise<boolean>;
  stopActivity(): Promise<void>;

  /**
   * Android: starts the foreground service, or updates its notification while it runs.
   * Rejects when the service is not running and the app is in the background. No-op on iOS.
   */
  startSession(options: SessionOptions): Promise<void>;
  stopSession(): Promise<void>;

  /**
   * Asks for a `wake` event at `at` (epoch milliseconds); `null` cancels. Best effort: the
   * core also checks its deadlines on every other event, because JavaScript timers do not
   * run in a suspended iOS app or a backgrounded Android app.
   */
  setWake(at: number | null): Promise<void>;

  getProviderState(): Promise<ProviderState>;
  /**
   * Resolves when the request was made. `motion` is asked for by `start()`, not by the app.
   * `debugNotifications` covers `notifications` and lets `notify` show something.
   */
  requestPermission(
    kind: PermissionKind | 'motion' | 'debugNotifications',
    rationale?: BackgroundPermissionRationale,
  ): Promise<void>;

  isPowerSaveMode(): Promise<Support<boolean>>;
  isIgnoringBatteryOptimizations(): Promise<Support<boolean>>;
  openBatterySettings(): Promise<Support<void>>;
  /** A value that changes with every device boot. Needed for `startOnBoot: false`. */
  getBootId(): Promise<Support<string>>;

  /**
   * Shows a local notification. It must settle within a few seconds, because an OS background
   * task stays open for it. Touches no other notification of the app.
   */
  notify(notification: DebugNotification): Promise<void>;

  /** Epoch milliseconds. */
  now(): number;
  createUuid(): string;
  /** Called only for messages the configured `logLevel` lets through. */
  log(level: Exclude<LogLevel, 'off'>, message: string): void;
}
