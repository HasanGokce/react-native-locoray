/** Version 1 wire contract; native engines own state, persistence and notifications. */
export const contractVersion = 1 as const;
export const lifecycleEvents = [
  'configured', 'permission-requested', 'permission-changed',
  'starting', 'started', 'stopped', 'blocked', 'error',
] as const;
export type LifecycleEvent = typeof lifecycleEvents[number];
export const trackingStatuses = ['unconfigured', 'stopped', 'starting', 'tracking', 'blocked'] as const;
export type TrackingStatus = typeof trackingStatuses[number];
export type PermissionKind = 'location' | 'backgroundLocation' | 'notifications';
export interface Subscription { remove(): void }
export interface NotificationMessage { title: string; body: string }
export interface NotificationOptions {
  /** Android foreground service notice remains mandatory even if this is empty. */
  events?: readonly LifecycleEvent[];
  messages?: Partial<Record<LifecycleEvent, NotificationMessage>>;
  foreground?: NotificationMessage;
}
export interface Configuration {
  accuracy?: 'balanced' | 'high';
  distanceFilter?: number;
  intervalMs?: number;
  /** Bounded local queue. Oldest records are evicted at the limit. */
  maxLocations?: number;
  notifications?: NotificationOptions;
}
export interface NativeConfiguration {
  contractVersion: 1;
  accuracy: 'balanced' | 'high';
  distanceFilter: number;
  intervalMs: number;
  maxLocations: number;
  notifications: {
    events: LifecycleEvent[];
    messages: Record<LifecycleEvent, NotificationMessage>;
    foreground: NotificationMessage;
  };
}
export interface TrackerState {
  status: TrackingStatus;
  /** Epoch milliseconds. */
  updatedAt: number;
}
export interface LifecycleRecord {
  id: string;
  type: LifecycleEvent;
  status: TrackingStatus;
  timestamp: number;
  /** Stable machine-readable reason, never raw coordinates or exception messages. */
  code: string;
}
export interface LocationRecord {
  id: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
}
export interface PermissionState {
  location: 'granted' | 'denied' | 'notDetermined';
  backgroundLocation: 'granted' | 'denied' | 'notDetermined';
  notifications: 'granted' | 'denied' | 'notDetermined';
  precise: boolean;
}
export interface NativePort {
  getPermissions(): Promise<PermissionState>;
  configure(config: NativeConfiguration): Promise<TrackerState>;
  requestPermission(kind: PermissionKind): Promise<void>;
  start(): Promise<TrackerState>;
  stop(): Promise<TrackerState>;
  getState(): Promise<TrackerState>;
  getLocations(limit: number): Promise<LocationRecord[]>;
  clearLocations(): Promise<void>;
  getHistory(limit: number): Promise<LifecycleRecord[]>;
  addListener(event: 'onLifecycle', listener: (record: LifecycleRecord) => void): Subscription;
  addListener(event: 'onLocation', listener: (record: LocationRecord) => void): Subscription;
}
