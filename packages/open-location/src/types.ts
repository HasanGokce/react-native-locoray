/** Public types. The documentation in `site/` is their specification. */

export type DesiredAccuracy = 'high' | 'balanced';
export type LogLevel = 'off' | 'error' | 'info' | 'verbose';

export interface NotificationOptions {
  title: string;
  text: string;
}

export interface BackgroundPermissionRationale {
  title: string;
  message: string;
  positiveAction: string;
  negativeAction: string;
}

export interface Config {
  desiredAccuracy?: DesiredAccuracy;
  /** Metres. */
  distanceFilter?: number;
  /** Minutes. */
  stopTimeout?: number;
  /** Metres. */
  stationaryRadius?: number;
  /** Seconds. */
  heartbeatInterval?: number;
  preventSuspend?: boolean;
  stopOnTerminate?: boolean;
  startOnBoot?: boolean;
  maxRecords?: number;
  maxDaysToPersist?: number;
  notification?: NotificationOptions;
  backgroundPermissionRationale?: BackgroundPermissionRationale;
  logLevel?: LogLevel;
  /** Local notifications that show what Locoray does. `true`: only in a development build. */
  debug?: boolean | 'always';
}

/** Config with every default filled in. The two options without a default stay optional. */
export type ResolvedConfig = Required<Omit<Config, 'notification' | 'backgroundPermissionRationale'>> &
  Pick<Config, 'notification' | 'backgroundPermissionRationale'>;

export type State = ResolvedConfig & {
  enabled: boolean;
  isMoving: boolean;
  /** Metres. */
  odometer: number;
};

export type ActivityType =
  | 'still' | 'walking' | 'on_foot' | 'running' | 'on_bicycle' | 'in_vehicle' | 'unknown';

export interface Activity {
  type: ActivityType;
  /** 0 to 100. */
  confidence: number;
}

export interface Coords {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
}

export type LocationEvent = 'motionchange' | 'heartbeat' | 'geofence';

/** What noticed that the device moves again. */
export type MotionTrigger = 'position' | 'region' | 'activity';

export interface Location {
  uuid: string;
  /** Epoch milliseconds. */
  timestamp: number;
  coords: Coords;
  isMoving: boolean;
  activity: Activity;
  /** Metres. */
  odometer: number;
  event: LocationEvent | null;
  /** Only on a `motionchange` to moving that Locoray noticed itself. */
  trigger?: MotionTrigger;
  extras: Record<string, unknown> | null;
}

export interface CurrentPositionOptions {
  samples?: number;
  /** Seconds. */
  timeout?: number;
  /** Milliseconds. */
  maximumAge?: number;
  persist?: boolean;
  extras?: Record<string, unknown>;
}

export interface LocationQuery {
  /** Epoch milliseconds, inclusive. */
  since?: number;
  limit?: number;
}

export interface Geofence {
  identifier: string;
  latitude: number;
  longitude: number;
  /** Metres. */
  radius: number;
  notifyOnEntry?: boolean;
  notifyOnExit?: boolean;
}

export type Authorization = 'always' | 'whenInUse' | 'denied' | 'notDetermined';

export interface ProviderState {
  enabled: boolean;
  authorization: Authorization;
  precise: boolean;
}

export type PermissionKind = 'location' | 'backgroundLocation' | 'notifications';

export interface MotionChangeEvent {
  isMoving: boolean;
  location: Location;
}

export interface HeartbeatEvent {
  location: Location;
}

export interface GeofenceEvent {
  identifier: string;
  action: 'ENTER' | 'EXIT';
  location: Location;
}

/** Payload of every event, keyed by the name the background task receives. */
export interface EventMap {
  location: Location;
  motionchange: MotionChangeEvent;
  activitychange: Activity;
  providerchange: ProviderState;
  heartbeat: HeartbeatEvent;
  geofence: GeofenceEvent;
  enabledchange: boolean;
  powersavechange: boolean;
}

export type EventName = keyof EventMap;

/** `{ name, params }`, discriminated by `name`. */
export type BackgroundEvent = { [K in EventName]: { name: K; params: EventMap[K] } }[EventName];

export type BackgroundHandler = (event: BackgroundEvent) => Promise<void>;

export interface Subscription {
  remove(): void;
}

export type ErrorCode =
  /** A config value, option or argument is outside its documented range. */
  | 'invalid-argument'
  /** `ready()` has never been called on this installation. */
  | 'not-ready'
  /** The call only makes sense while tracking is on and not blocked. */
  | 'not-tracking'
  /** The location permission needed for the call is missing. */
  | 'permission-denied'
  /** No position arrived in time. */
  | 'position-unavailable'
  /** This build has no implementation of the feature. */
  | 'unsupported';

export class LocorayError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'LocorayError';
    this.code = code;
  }
}

export interface LocorayApi {
  ready(config: Config): Promise<State>;
  setConfig(config: Partial<Config>): Promise<State>;
  start(): Promise<State>;
  stop(): Promise<State>;
  getState(): Promise<State>;

  getCurrentPosition(options?: CurrentPositionOptions): Promise<Location>;
  changePace(isMoving: boolean): Promise<void>;

  getLocations(options?: LocationQuery): Promise<Location[]>;
  getCount(): Promise<number>;
  destroyLocation(uuid: string): Promise<void>;
  destroyLocations(): Promise<void>;

  getOdometer(): Promise<number>;
  resetOdometer(): Promise<void>;

  addGeofence(geofence: Geofence): Promise<void>;
  addGeofences(geofences: Geofence[]): Promise<void>;
  removeGeofence(identifier: string): Promise<void>;
  removeGeofences(): Promise<void>;
  getGeofences(): Promise<Geofence[]>;

  getProviderState(): Promise<ProviderState>;
  requestPermission(kind: PermissionKind): Promise<void>;
  isPowerSaveMode(): Promise<boolean>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  openBatterySettings(): Promise<void>;

  defineBackgroundTask(handler: BackgroundHandler): void;

  onLocation(callback: (location: Location) => void): Subscription;
  onMotionChange(callback: (event: MotionChangeEvent) => void): Subscription;
  onActivityChange(callback: (activity: Activity) => void): Subscription;
  onProviderChange(callback: (provider: ProviderState) => void): Subscription;
  onHeartbeat(callback: (event: HeartbeatEvent) => void): Subscription;
  onGeofence(callback: (event: GeofenceEvent) => void): Subscription;
  onEnabledChange(callback: (enabled: boolean) => void): Subscription;
  onPowerSaveChange(callback: (isPowerSaveMode: boolean) => void): Subscription;
}
