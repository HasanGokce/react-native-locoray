import { MotionActivityConfidence, MotionActivityType } from 'expo-location';
import {
  GeofencingEventState, LocationAccuracy, LocationProfile, LocationScope, type LocationPermissionResponse,
} from 'expo-location/next';
import type { DeliveryRequest, EnginePosition } from '../engine.js';
import type { Activity, ActivityType, DesiredAccuracy, ProviderState } from '../types.js';

/**
 * iOS delivers about one position per second for every profile except LOW_POWER, which waits
 * for 3000 m. Android: OTHER_NAVIGATION is 5 s / 10 m, DEFAULT 1 min / 100 m, LOW_POWER
 * 15 min / 500 m. Rates are from Expo's source; unverified on devices.
 */
export function movingProfile(platform: 'ios' | 'android', accuracy: DesiredAccuracy): LocationProfile {
  return platform === 'android' && accuracy === 'high' ? LocationProfile.OTHER_NAVIGATION : LocationProfile.DEFAULT;
}

/**
 * iOS keeps the moving profile while stationary. LOW_POWER would miss any journey shorter than
 * 3000 m, and switching to it ends the background activity session, which Apple lets an app
 * begin only in the foreground. Apple pauses the default delivery by itself for a device that
 * lies still and wakes the app when it moves (WWDC23 session 10180; unverified on devices).
 */
export function profileFor(platform: 'ios' | 'android', request: DeliveryRequest): LocationProfile {
  if (platform === 'ios' || request.pace === 'moving') return movingProfile(platform, request.accuracy);
  return LocationProfile.LOW_POWER;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numberOrNull = (value: unknown): number | null => (isNumber(value) ? value : null);

/** `null` when the data is not a position. */
export function toPosition(data: unknown): EnginePosition | null {
  if (!isRecord(data) || !isRecord(data.coordinates)) return null;
  const { latitude, longitude } = data.coordinates;
  if (!isNumber(latitude) || !isNumber(longitude) || !isNumber(data.timestamp)) return null;
  return {
    // iOS reports fractions of a millisecond.
    timestamp: Math.round(data.timestamp),
    coords: {
      latitude,
      longitude,
      accuracy: numberOrNull(data.horizontalAccuracy),
      altitude: numberOrNull(data.altitude),
      speed: numberOrNull(data.speed),
      heading: numberOrNull(data.heading),
    },
  };
}

/** `null` when the data is not a geofencing event. */
export function toGeofence(data: unknown): { identifier: string; inside: boolean; timestamp: number } | null {
  if (!isRecord(data) || typeof data.identifier !== 'string' || !isNumber(data.timestamp)) return null;
  const inside = data.state === GeofencingEventState.Inside;
  if (!inside && data.state !== GeofencingEventState.Outside) return null;
  return { identifier: data.identifier, inside, timestamp: Math.round(data.timestamp) };
}

/** Moving types first: on equal confidence the earlier entry wins. */
const ACTIVITY_TYPES: readonly (readonly [MotionActivityType, ActivityType])[] = [
  [MotionActivityType.Automotive, 'in_vehicle'],
  [MotionActivityType.Cycling, 'on_bicycle'],
  [MotionActivityType.Running, 'running'],
  [MotionActivityType.Walking, 'walking'],
  [MotionActivityType.Stationary, 'still'],
  [MotionActivityType.Unknown, 'unknown'],
];

function toConfidence(value: unknown): number {
  if (value === MotionActivityConfidence.High) return 100;
  return value === MotionActivityConfidence.Medium ? 66 : 33;
}

/** `null` when the data is not what Expo sends to a motion activity task. */
export function toActivity(data: unknown): { activity: Activity; timestamp: number } | null {
  if (!isRecord(data) || !isRecord(data.activity)) return null;
  const { activities, timestamp } = data.activity;
  if (!isRecord(activities) || !isNumber(timestamp)) return null;
  let activity: Activity = { type: 'unknown', confidence: 0 };
  for (const [expoType, type] of ACTIVITY_TYPES) {
    const entry = activities[expoType];
    if (!isRecord(entry) || entry.detected !== true) continue;
    const confidence = toConfidence(entry.confidence);
    if (confidence > activity.confidence) activity = { type, confidence };
  }
  return { activity, timestamp: Math.round(timestamp) };
}

export function toProviderState(
  enabled: boolean,
  foreground: Pick<LocationPermissionResponse, 'granted' | 'status' | 'accuracy'>,
  background: Pick<LocationPermissionResponse, 'scope'>,
): ProviderState {
  const precise = foreground.accuracy === LocationAccuracy.FULL;
  if (background.scope === LocationScope.ALWAYS) return { enabled, authorization: 'always', precise };
  if (foreground.granted) return { enabled, authorization: 'whenInUse', precise };
  const undetermined = String(foreground.status) === 'undetermined';
  return { enabled, authorization: undetermined ? 'notDetermined' : 'denied', precise };
}
