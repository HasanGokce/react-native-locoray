import type { EnginePosition, EngineStore } from './engine.js';
import { LocorayError, type Activity, type Location, type LocationEvent, type LocationQuery, type MotionTrigger } from './types.js';

export interface Retention {
  maxRecords: number;
  maxDaysToPersist: number;
}

const DAY_MS = 86_400_000;

function copyExtras(extras: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (extras === undefined || extras === null) return null;
  const prototype: unknown = typeof extras === 'object' ? Object.getPrototypeOf(extras) : undefined;
  if (typeof extras !== 'object' || (prototype !== Object.prototype && prototype !== null)) {
    throw new LocorayError('invalid-argument', 'extras must be a plain object');
  }
  try {
    return JSON.parse(JSON.stringify(extras)) as Record<string, unknown>;
  } catch {
    throw new LocorayError('invalid-argument', 'extras must be serialisable to JSON');
  }
}

/** Builds the stored record. Every key but `trigger` is always present; nothing is shared with the inputs. */
export function createLocation(input: {
  uuid: string;
  position: EnginePosition;
  isMoving: boolean;
  activity: Activity;
  odometer: number;
  event: LocationEvent | null;
  trigger?: MotionTrigger | null;
  extras?: Record<string, unknown> | null;
}): Location {
  const { coords } = input.position;
  return {
    uuid: input.uuid,
    timestamp: input.position.timestamp,
    coords: {
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracy: coords.accuracy ?? null,
      altitude: coords.altitude ?? null,
      speed: coords.speed ?? null,
      heading: coords.heading ?? null,
    },
    isMoving: input.isMoving,
    activity: { type: input.activity.type, confidence: input.activity.confidence },
    odometer: input.odometer,
    event: input.event,
    ...(input.trigger ? { trigger: input.trigger } : {}),
    extras: copyExtras(input.extras),
  };
}

export interface LocationQueue {
  /** Resolves once the row is stored. A failed insert rejects; a failed prune is only reported. */
  add(location: Location, retention: Retention, now: number): Promise<void>;
  list(query: LocationQuery | undefined, retention: Retention, now: number): Promise<Location[]>;
  count(retention: Retention, now: number): Promise<number>;
  destroy(uuid: string): Promise<void>;
  destroyAll(): Promise<void>;
}

function checkQuery(query: unknown): LocationQuery {
  if (query === undefined) return {};
  if (typeof query !== 'object' || query === null) {
    throw new LocorayError('invalid-argument', 'options must be an object');
  }
  const { since, limit } = query as { since?: unknown; limit?: unknown };
  const result: LocationQuery = {};
  if (since !== undefined) {
    if (typeof since !== 'number' || !Number.isFinite(since) || since < 0) {
      throw new LocorayError('invalid-argument', 'since must be a number of milliseconds, 0 or more');
    }
    result.since = since;
  }
  if (limit !== undefined) {
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1) {
      throw new LocorayError('invalid-argument', 'limit must be an integer, 1 or more');
    }
    result.limit = limit;
  }
  return result;
}

export function createLocationQueue(
  store: EngineStore,
  onPruneError: (error: unknown) => void,
): LocationQueue {
  const prune = async (retention: Retention, now: number): Promise<void> => {
    try {
      await store.pruneLocations({
        olderThan: now - retention.maxDaysToPersist * DAY_MS,
        keep: retention.maxRecords,
      });
    } catch (error) {
      onPruneError(error);
    }
  };

  return {
    async add(location, retention, now) {
      await store.insertLocation(location);
      await prune(retention, now);
    },
    async list(query, retention, now) {
      const checked = checkQuery(query);
      await prune(retention, now);
      return store.listLocations(checked);
    },
    async count(retention, now) {
      await prune(retention, now);
      return store.countLocations();
    },
    async destroy(uuid) {
      if (typeof uuid !== 'string' || uuid === '') {
        throw new LocorayError('invalid-argument', 'uuid must be a non-empty string');
      }
      await store.deleteLocation(uuid);
    },
    destroyAll: () => store.deleteAllLocations(),
  };
}
