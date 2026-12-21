import { resolveConfig } from './config.js';
import type { EnginePosition } from './engine.js';
import { distanceBetween } from './geo.js';
import type { GeofenceEntry } from './geofences.js';
import type { HeartbeatState } from './heartbeat.js';
import type { MotionState } from './motion.js';
import { allUnknown, nothingRegistered, registrationKeys, type Registrations } from './tracker-registrations.js';
import type { Activity, ProviderState, ResolvedConfig } from './types.js';

/** What exists only between `start()` and `stop()`. */
export interface Tracking {
  /** The boot tracking was last seen running in; `null` when the engine cannot tell. */
  bootId: string | null;
  /** Location services are off or the permission is gone; tracking resumes by itself. */
  blocked: boolean;
  motion: MotionState;
  /** The motion state changed while no position was known: the next fix reports it. */
  changePending: boolean;
  lastFix: EnginePosition | null;
  activity: Activity;
  /** `null` while moving or blocked. */
  heartbeat: HeartbeatState | null;
}

/** Everything the core knows, stored as one JSON document. Never changed in place. */
export interface PersistedState {
  readonly version: 1;
  readonly config: ResolvedConfig;
  /** `null`: tracking is off. */
  readonly tracking: Readonly<Tracking> | null;
  /** Metres. */
  readonly odometer: number;
  readonly provider: ProviderState | null;
  readonly powerSave: boolean | null;
  readonly geofences: readonly GeofenceEntry[];
  readonly registered: Registrations;
}

const LAST_FIX_M = 25;

export function createState(config: ResolvedConfig, registered: Registrations): PersistedState {
  return {
    version: 1, config, tracking: null, odometer: 0, provider: null, powerSave: null, geofences: [], registered,
  };
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number';
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const orNull = (check: (value: unknown) => boolean) => (value: unknown) => value === null || check(value);

const isPoint = (value: unknown) => isObject(value) && isNumber(value.latitude) && isNumber(value.longitude);
const isFix = (value: unknown) => isObject(value) && isNumber(value.timestamp) && isPoint(value.coords);

const isRecordedPoint = (value: unknown) => isPoint(value) && isObject(value) && isNumber(value.timestamp);

const isMotion = (value: unknown): value is MotionState => isObject(value)
  && isBoolean(value.isMoving) && isNumber(value.movedAt)
  && orNull(isPoint)(value.anchor) && orNull(isPoint)(value.seen)
  && orNull(isNumber)(value.fixAt) && isNumber(value.streamAt)
  && Array.isArray(value.trail) && value.trail.every(isRecordedPoint);

const isTracking = (value: unknown): value is Tracking => isObject(value)
  && orNull((id) => typeof id === 'string')(value.bootId)
  && isBoolean(value.blocked) && isBoolean(value.changePending) && isMotion(value.motion)
  && orNull(isFix)(value.lastFix)
  && isObject(value.activity) && typeof value.activity.type === 'string' && isNumber(value.activity.confidence)
  && orNull((heartbeat) => isObject(heartbeat) && isNumber(heartbeat.dueAt))(value.heartbeat);

const isProvider = (value: unknown): value is ProviderState => isObject(value)
  && isBoolean(value.enabled) && typeof value.authorization === 'string' && isBoolean(value.precise);

const isGeofences = (value: unknown): value is GeofenceEntry[] => Array.isArray(value)
  && value.every((entry) => isObject(entry) && isObject(entry.geofence)
    && typeof entry.geofence.identifier === 'string' && isPoint(entry.geofence)
    && isNumber(entry.geofence.radius) && orNull(isBoolean)(entry.inside));

const isRegistrations = (value: unknown): value is Registrations => {
  if (!isObject(value) || !isObject(value.known) || !isObject(value.holdUntil)) return false;
  const { known } = value;
  return registrationKeys.every((key) => key in known);
};

/** Throws when the content is damaged or was written by another version. */
export function parseState(json: string): PersistedState {
  const value: unknown = JSON.parse(json);
  if (!isObject(value)) throw new Error('not an object');
  if (value.version !== 1) throw new Error('unknown version');
  const { config, tracking, odometer, provider, powerSave, geofences, registered } = value;
  if (!isObject(config)) throw new Error('no config');
  if (tracking !== null && !isTracking(tracking)) throw new Error('invalid tracking state');
  if (!isNumber(odometer)) throw new Error('invalid odometer');
  if (provider !== null && !isProvider(provider)) throw new Error('invalid provider state');
  if (powerSave !== null && !isBoolean(powerSave)) throw new Error('invalid power-save state');
  if (!isGeofences(geofences)) throw new Error('invalid geofences');
  const registrations = isRegistrations(registered) ? registered : allUnknown();
  return {
    version: 1,
    config: resolveConfig(config),
    tracking, odometer, provider, powerSave, geofences,
    // An engine may keep its wake in a timer that died with the process, so it is set again.
    registered: { ...registrations, known: { ...registrations.known, wake: nothingRegistered.wake } },
  };
}

function isFixWorthSaving(saved: EnginePosition | null, next: EnginePosition | null): boolean {
  if (saved === null || next === null) return saved !== next;
  return distanceBetween(saved.coords, next.coords) >= Math.max(LAST_FIX_M, next.coords.accuracy ?? 0);
}

/**
 * Whether `next` holds something a later process needs. Positions arrive every second on
 * iOS, so small moves of the last fix, activity confidence and the wake do not count.
 */
export function isWorthSaving(saved: PersistedState | null, next: PersistedState): boolean {
  if (saved === null) return true;
  if (saved === next) return false;
  if (saved.config !== next.config || saved.odometer !== next.odometer || saved.provider !== next.provider
    || saved.powerSave !== next.powerSave || saved.geofences !== next.geofences) return true;
  if (saved.registered !== next.registered
    && registrationKeys.some((key) => key !== 'wake' && (
      saved.registered.known[key] !== next.registered.known[key]
      || saved.registered.holdUntil[key] !== next.registered.holdUntil[key]))) return true;

  const [before, after] = [saved.tracking, next.tracking];
  if (before === null || after === null) return before !== after;
  return before.bootId !== after.bootId || before.blocked !== after.blocked || before.motion !== after.motion
    || before.changePending !== after.changePending || before.heartbeat !== after.heartbeat
    || before.activity.type !== after.activity.type || isFixWorthSaving(before.lastFix, after.lastFix);
}
