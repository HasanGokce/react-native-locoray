import type { EnginePosition } from './engine.js';
import { distanceBetween, type Point } from './geo.js';
import type { Activity, ActivityType } from './types.js';

/**
 * Decides whether the device is moving and which positions are worth recording. Pure
 * functions over a state that is stored as JSON and may be restored hours later. A step
 * that returns the state it was given has nothing to save.
 */

export interface MotionSettings {
  platform: 'ios' | 'android';
  /** Metres. */
  distanceFilter: number;
  /** Minutes. */
  stopTimeout: number;
  /** Metres. */
  stationaryRadius: number;
}

export interface MotionState {
  isMoving: boolean;
  /** When movement was last seen, or when `setPace` last chose the state. */
  movedAt: number;
  /** Moving: where a fix last proved movement. Stationary: the centre of the circle. */
  anchor: Point | null;
  /** The last position seen, within `MOVEMENT_M`: smaller changes are not worth saving. */
  seen: Point | null;
  /** Timestamp of the last fix that changed the state. */
  fixAt: number | null;
  recorded: (Point & { timestamp: number }) | null;
}

export interface MotionStep {
  state: MotionState;
  /** The position of this step passes the distance filter and must be recorded. */
  record: boolean;
  /** The new `isMoving`, or `null` when it did not change. */
  change: boolean | null;
}

const MINUTE_MS = 60_000;
const MOVEMENT_M = 25;
const MIN_ACTIVITY_CONFIDENCE = 60;
const MOVING_ACTIVITIES: readonly ActivityType[] =
  ['walking', 'on_foot', 'running', 'on_bicycle', 'in_vehicle'];

/**
 * A stored time more than this far ahead of a new event was written with a wrong clock and
 * is dropped. Smaller steps back are treated as late delivery, so a wrong clock can hold
 * tracking up for an hour at most.
 */
const CLOCK_CORRECTION_MS = 60 * MINUTE_MS;

const pointOf = ({ coords }: EnginePosition): Point =>
  ({ latitude: coords.latitude, longitude: coords.longitude });

const accuracyOf = ({ coords }: EnginePosition): number => Math.max(0, coords.accuracy ?? 0);

const isAheadOfClock = (stored: number, at: number) => stored - at > CLOCK_CORRECTION_MS;

/** Events can arrive late, so an older time does not replace a newer one. */
const latest = (stored: number, at: number) =>
  (at > stored || isAheadOfClock(stored, at) ? at : stored);

const unchanged = (state: MotionState): MotionStep => ({ state, record: false, change: null });

/** Movement without a position: a moving activity or a region exit. */
function movementAt(state: MotionState, at: number): MotionStep {
  if (!state.isMoving) {
    return { state: { ...state, isMoving: true, movedAt: at }, record: false, change: true };
  }
  const movedAt = latest(state.movedAt, at);
  return unchanged(movedAt === state.movedAt ? state : { ...state, movedAt });
}

/** Moving, nothing seen yet. */
export function startMotion(now: number): MotionState {
  return { isMoving: true, movedAt: now, anchor: null, seen: null, fixAt: null, recorded: null };
}

export function onPosition(
  state: MotionState, position: EnginePosition, settings: MotionSettings,
): MotionStep {
  const { timestamp } = position;
  const corrected = state.fixAt !== null && isAheadOfClock(state.fixAt, timestamp);
  if (state.fixAt !== null && timestamp <= state.fixAt && !corrected) return unchanged(state);

  const point = pointOf(position);
  const accuracy = accuracyOf(position);
  const recorded = { ...point, timestamp };

  if (!state.isMoving) {
    if (state.anchor === null) {
      return unchanged({ ...state, anchor: point, seen: point, fixAt: timestamp });
    }
    if (distanceBetween(state.anchor, point) - accuracy <= settings.stationaryRadius) {
      return unchanged(corrected ? { ...state, fixAt: timestamp } : state);
    }
    return {
      state: {
        isMoving: true, movedAt: timestamp, anchor: point, seen: point, fixAt: timestamp, recorded,
      },
      record: true,
      change: true,
    };
  }

  const moved = state.anchor !== null
    && distanceBetween(state.anchor, point) >= Math.max(MOVEMENT_M, accuracy);
  // After a clock correction the old stop timer means nothing: at the latest it starts here.
  const startedAt = corrected ? Math.min(state.movedAt, timestamp) : state.movedAt;
  const next: MotionState = {
    ...state,
    movedAt: moved ? latest(startedAt, timestamp) : startedAt,
    anchor: moved || state.anchor === null ? point : state.anchor,
    seen: point,
    fixAt: timestamp,
  };

  const deadline = stopDeadline(next, settings);
  if (!moved && deadline !== null && timestamp >= deadline) {
    return { state: { ...next, isMoving: false, anchor: point }, record: false, change: false };
  }

  const record = state.recorded === null
    || settings.distanceFilter === 0
    || distanceBetween(state.recorded, point) >= Math.max(settings.distanceFilter, accuracy);
  if (record) return { state: { ...next, recorded }, record: true, change: null };

  const worthSaving = moved || corrected || state.anchor === null
    || state.seen === null || distanceBetween(state.seen, point) >= MOVEMENT_M;
  return unchanged(worthSaving ? next : state);
}

export function onActivity(
  state: MotionState, activity: Activity, at: number, settings: MotionSettings,
): MotionStep {
  const isMovement = MOVING_ACTIVITIES.includes(activity.type)
    && activity.confidence >= MIN_ACTIVITY_CONFIDENCE;
  if (!isMovement) return onTick(state, at, settings);
  if (state.isMoving) return movementAt(state, at);
  // iOS leaves stationary by position or region only. An activity from before the last
  // movement, or before a forced stop, is old news.
  const isNews = latest(state.movedAt, at) === at;
  return settings.platform === 'android' && isNews ? movementAt(state, at) : unchanged(state);
}

/** The device left Locoray's own region. */
export function onRegionExit(state: MotionState, at: number): MotionStep {
  return movementAt(state, at);
}

/** Time passed and nothing else is known. */
export function onTick(state: MotionState, now: number, settings: MotionSettings): MotionStep {
  if (!state.isMoving) return unchanged(state);
  if (isAheadOfClock(state.movedAt, now)) return unchanged({ ...state, movedAt: now });
  const deadline = stopDeadline(state, settings);
  if (deadline === null || now < deadline) return unchanged(state);
  return {
    state: { ...state, isMoving: false, anchor: state.seen ?? state.anchor },
    record: false,
    change: false,
  };
}

/** `record` is always false: the caller records the motion change itself. */
export function setPace(
  state: MotionState, isMoving: boolean, now: number, position: EnginePosition | null,
): MotionStep {
  const change = state.isMoving === isMoving ? null : isMoving;
  if (change === null && !isMoving && position === null) return unchanged(state);
  const point = position === null ? null : pointOf(position);
  const anchor = change === false ? state.seen ?? state.anchor : state.anchor;
  return {
    state: {
      ...state,
      isMoving,
      movedAt: now,
      anchor: point ?? anchor,
      seen: point ?? state.seen,
      fixAt: position === null ? state.fixAt : latest(state.fixAt ?? position.timestamp, position.timestamp),
    },
    record: false,
    change,
  };
}

/** The caller recorded this position itself: a motion change or `getCurrentPosition`. */
export function markRecorded(state: MotionState, position: EnginePosition): MotionState {
  return { ...state, recorded: { ...pointOf(position), timestamp: position.timestamp } };
}

/** The baseline of the distance filter and the odometer. */
export function lastRecorded(state: MotionState): (Point & { timestamp: number }) | null {
  return state.recorded;
}

/** When `onTick` switches to stationary; `null` while stationary. */
export function stopDeadline(state: MotionState, settings: MotionSettings): number | null {
  return state.isMoving ? state.movedAt + settings.stopTimeout * MINUTE_MS : null;
}
