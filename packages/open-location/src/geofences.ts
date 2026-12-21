import type { Geofence } from './types.js';
import { LocorayError } from './types.js';
import type { Region } from './engine.js';

export interface GeofenceEntry {
  geofence: Required<Geofence>;
  /** Last known state; null: not known yet. */
  inside: boolean | null;
}

/** The OS allows 20 (iOS) and 100 (Android) regions per app; Locoray keeps one on both platforms. */
export function geofenceLimit(platform: 'ios' | 'android'): number {
  return platform === 'ios' ? 19 : 99;
}

/** Expo's task name, a slash and the identifier share Android's 100 characters. */
const ANDROID_IDENTIFIER_LENGTH = 89;

const bad = (message: string): never => {
  throw new LocorayError('invalid-argument', message);
};

function normalise(g: Geofence): Required<Geofence> {
  // JavaScript callers can pass anything.
  if (typeof g !== 'object' || g === null || Array.isArray(g)) bad('a geofence must be an object');
  if (typeof g.identifier !== 'string' || g.identifier === '') bad('geofence identifier must be a non-empty string');
  const inRange = (v: unknown, min: number, max: number): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  if (!inRange(g.latitude, -90, 90)) bad(`geofence "${g.identifier}": latitude must be between -90 and 90`);
  if (!inRange(g.longitude, -180, 180)) bad(`geofence "${g.identifier}": longitude must be between -180 and 180`);
  if (typeof g.radius !== 'number' || !Number.isFinite(g.radius) || g.radius <= 0) {
    bad(`geofence "${g.identifier}": radius must be a number greater than 0`);
  }
  for (const flag of [g.notifyOnEntry, g.notifyOnExit]) {
    if (flag !== undefined && typeof flag !== 'boolean') bad(`geofence "${g.identifier}": notify flags must be booleans`);
  }
  return {
    identifier: g.identifier,
    latitude: g.latitude,
    longitude: g.longitude,
    radius: g.radius,
    notifyOnEntry: g.notifyOnEntry ?? true,
    notifyOnExit: g.notifyOnExit ?? true,
  };
}

export function addGeofences(
  entries: readonly GeofenceEntry[],
  added: readonly Geofence[],
  platform: 'ios' | 'android',
): readonly GeofenceEntry[] {
  if (!Array.isArray(added)) bad('geofences must be an array');
  const seen = new Set<string>();
  const fences = added.map((g) => {
    const n = normalise(g);
    if (platform === 'android' && n.identifier.length > ANDROID_IDENTIFIER_LENGTH) {
      bad(`a geofence identifier can have at most ${ANDROID_IDENTIFIER_LENGTH} characters on Android`);
    }
    if (seen.has(n.identifier)) bad(`geofence "${n.identifier}" appears twice in one call`);
    seen.add(n.identifier);
    return n;
  });

  const result = entries.slice();
  for (const fence of fences) {
    const at = result.findIndex((e) => e.geofence.identifier === fence.identifier);
    const old = at < 0 ? undefined : result[at];
    if (old === undefined) {
      result.push({ geofence: fence, inside: null });
    } else {
      const sameArea =
        old.geofence.latitude === fence.latitude &&
        old.geofence.longitude === fence.longitude &&
        old.geofence.radius === fence.radius;
      result[at] = { geofence: fence, inside: sameArea ? old.inside : null };
    }
  }
  const limit = geofenceLimit(platform);
  if (result.length > limit) bad(`at most ${limit} geofences are allowed on ${platform}`);
  return result;
}

export function removeGeofence(entries: readonly GeofenceEntry[], identifier: string): readonly GeofenceEntry[] {
  if (typeof identifier !== 'string' || identifier === '') bad('geofence identifier must be a non-empty string');
  if (!entries.some((e) => e.geofence.identifier === identifier)) return entries;
  return entries.filter((e) => e.geofence.identifier !== identifier);
}

export function listGeofences(entries: readonly GeofenceEntry[]): Geofence[] {
  return entries.map((e) => ({ ...e.geofence }));
}

export function toRegions(entries: readonly GeofenceEntry[]): Region[] {
  return entries.map(({ geofence: g }) => ({
    identifier: g.identifier,
    latitude: g.latitude,
    longitude: g.longitude,
    radius: g.radius,
  }));
}

/**
 * The OS resends current states after every registration and relaunch, so only real changes give an action.
 * First report (inside null): inside is an ENTER, outside is nothing.
 */
export function crossGeofence(
  entries: readonly GeofenceEntry[],
  identifier: string,
  inside: boolean,
): { entries: readonly GeofenceEntry[]; action: 'ENTER' | 'EXIT' | null } {
  const at = entries.findIndex((e) => e.geofence.identifier === identifier);
  const entry = at < 0 ? undefined : entries[at];
  if (entry === undefined || entry.inside === inside) return { entries, action: null };

  let action: 'ENTER' | 'EXIT' | null = null;
  if (inside) action = entry.geofence.notifyOnEntry ? 'ENTER' : null;
  else if (entry.inside === true) action = entry.geofence.notifyOnExit ? 'EXIT' : null;

  const next = entries.slice();
  next[at] = { geofence: entry.geofence, inside };
  return { entries: next, action };
}
