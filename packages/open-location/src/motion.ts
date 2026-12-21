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

export type RecordedPoint = Point & { timestamp: number };

/**
 * `stream`: delivered by the OS on its own, on Android in batches that are minutes late.
 * `requested`: asked for by Locoray, so it can overtake stream fixes that are older.
 */
export type FixSource = 'stream' | 'requested';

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
  /** Stream fixes up to this time have been handled; a late fix must be newer. */
  streamAt: number;
  /**
   * Recorded points in time order, back to the last one a late fix can follow. The last is
   * the baseline of the distance filter and the odometer.
   */
  trail: readonly RecordedPoint[];
}

export interface MotionStep {
  state: MotionState;
  /** The position of this step passes the distance filter and must be recorded. */
  record: boolean;
  /** The new `isMoving`, or `null` when it did not change. */
  change: boolean | null;
  /** Set when the recorded position is late: it belongs before points recorded earlier. */
  late?: {
    /** What it adds to the length of the recorded path, in metres. */
    detour: number;
    /** Length of the path from this position to the last recorded one, in metres. */
    remaining: number;
  };
}

const MINUTE_MS = 60_000;
const MOVEMENT_M = 25;
const MIN_ACTIVITY_CONFIDENCE = 60;
/** Only positions requested between two batches add up, so this is rarely reached. */
const MAX_TRAIL = 50;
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

const pathLength = (points: readonly Point[]) => points.reduce((sum, point, index) => {
  const previous = points[index - 1];
  return previous === undefined ? sum : sum + distanceBetween(previous, point);
}, 0);

/** Puts a recorded point in its place and forgets what no late fix can need. */
function withRecord(state: MotionState, point: RecordedPoint): MotionState {
  const trail = [
    ...state.trail.filter(({ timestamp }) => timestamp < point.timestamp),
    point,
    ...state.trail.filter(({ timestamp }) => timestamp > point.timestamp),
  ];
  const handled = trail.filter(({ timestamp }) => timestamp <= state.streamAt).length;
  const kept = trail.slice(Math.max(0, handled - 1, trail.length - MAX_TRAIL));
  // Before a point that was cut off, a late fix would no longer find its neighbours.
  const isCut = trail.length - Math.max(0, handled - 1) > MAX_TRAIL;
  const streamAt = isCut ? Math.max(state.streamAt, kept[0]?.timestamp ?? 0) : state.streamAt;
  return { ...state, trail: kept, streamAt };
}

/** The stored times come from a wrong clock: only the last recorded place is still true. */
function withClockCorrected(state: MotionState, at: number): MotionState {
  const last = lastRecorded(state);
  return { ...state, streamAt: at, trail: last === null ? [] : [{ ...last, timestamp: at - 1 }] };
}

const newestFix = (state: MotionState) =>
  Math.max(state.fixAt ?? -Infinity, lastRecorded(state)?.timestamp ?? -Infinity);

const passesFilter = (from: Point | null, point: Point, accuracy: number, distanceFilter: number) =>
  from === null || distanceFilter === 0 || distanceBetween(from, point) >= Math.max(distanceFilter, accuracy);

/**
 * A stream fix that a newer position has overtaken. It can fill a gap in the recorded path,
 * but it says nothing about what the device does now.
 */
function onLateFix(state: MotionState, point: RecordedPoint, accuracy: number, distanceFilter: number): MotionStep {
  const { timestamp } = point;
  if (timestamp <= state.streamAt || state.trail.some((other) => other.timestamp === timestamp)) return unchanged(state);
  const previous = state.trail.filter((other) => other.timestamp < timestamp).at(-1) ?? null;
  const following = state.trail.filter((other) => other.timestamp > timestamp);
  // While stationary only the way to the stop is of interest, not the wandering after it.
  if (following.length === 0 && !state.isMoving && timestamp >= state.movedAt) return unchanged(state);
  if (!passesFilter(previous, point, accuracy, distanceFilter)) return unchanged(state);
  const around = previous === null ? following : [previous, ...following];
  const through = previous === null ? [point, ...following] : [previous, point, ...following];
  return {
    state: withRecord({ ...state, streamAt: timestamp }, point),
    record: true,
    change: null,
    late: {
      detour: Math.max(0, pathLength(through) - pathLength(around)),
      remaining: pathLength([point, ...following]),
    },
  };
}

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
  return { isMoving: true, movedAt: now, anchor: null, seen: null, fixAt: null, streamAt: now, trail: [] };
}

export function onPosition(
  stored: MotionState, position: EnginePosition, settings: MotionSettings, source: FixSource = 'stream',
): MotionStep {
  const { timestamp } = position;
  const point = pointOf(position);
  const accuracy = accuracyOf(position);
  const recorded = { ...point, timestamp };
  const newest = newestFix(stored);
  const corrected = isAheadOfClock(newest, timestamp);
  if (!corrected) {
    // Also one from before `changePace(false)`: it must not undo the call.
    const isBeforeStop = !stored.isMoving && stored.anchor !== null
      && timestamp < stored.movedAt && !isAheadOfClock(stored.movedAt, timestamp);
    if (source === 'stream' && (timestamp <= newest || isBeforeStop)) {
      return onLateFix(stored, recorded, accuracy, settings.distanceFilter);
    }
    if (stored.fixAt !== null && timestamp <= stored.fixAt) return unchanged(stored);
  }
  const state = corrected ? withClockCorrected(stored, timestamp) : stored;
  // On iOS a fix comes every second. One that changes nothing else is not worth a new state:
  // if it comes again it is measured from the same point and still changes nothing.
  const streamAt = source === 'stream' ? timestamp : state.streamAt;

  if (!state.isMoving) {
    if (state.anchor === null) {
      return unchanged({ ...state, streamAt, anchor: point, seen: point, fixAt: timestamp });
    }
    if (distanceBetween(state.anchor, point) - accuracy <= settings.stationaryRadius) {
      return unchanged(corrected ? { ...state, fixAt: timestamp } : stored);
    }
    return {
      state: withRecord({
        ...state, streamAt, isMoving: true, movedAt: timestamp, anchor: point, seen: point, fixAt: timestamp,
      }, recorded),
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
    streamAt,
    movedAt: moved ? latest(startedAt, timestamp) : startedAt,
    anchor: moved || state.anchor === null ? point : state.anchor,
    seen: point,
    fixAt: timestamp,
  };

  const deadline = stopDeadline(next, settings);
  if (!moved && deadline !== null && timestamp >= deadline) {
    return { state: { ...next, isMoving: false, anchor: point }, record: false, change: false };
  }

  const last = lastRecorded(state);
  // A requested fix may be the last recorded one itself, seen here only for its movement.
  const isNewer = last === null || timestamp > last.timestamp;
  if (isNewer && passesFilter(last, point, accuracy, settings.distanceFilter)) {
    return { state: withRecord(next, recorded), record: true, change: null };
  }

  const worthSaving = moved || corrected || state.anchor === null
    || state.seen === null || distanceBetween(state.seen, point) >= MOVEMENT_M;
  return unchanged(worthSaving ? next : stored);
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

/**
 * The caller recorded this position itself: a motion change or `getCurrentPosition`. The
 * baseline never moves back to an older position.
 */
export function markRecorded(state: MotionState, position: EnginePosition): MotionState {
  const { timestamp } = position;
  const last = lastRecorded(state)?.timestamp ?? -Infinity;
  if (isAheadOfClock(last, timestamp)) state = withClockCorrected(state, timestamp);
  else if (timestamp < last) return state;
  return withRecord(state, { ...pointOf(position), timestamp });
}

/** The baseline of the distance filter and the odometer. */
export function lastRecorded(state: MotionState): RecordedPoint | null {
  return state.trail.at(-1) ?? null;
}

/** When `onTick` switches to stationary; `null` while stationary. */
export function stopDeadline(state: MotionState, settings: MotionSettings): number | null {
  return state.isMoving ? state.movedAt + settings.stopTimeout * MINUTE_MS : null;
}
