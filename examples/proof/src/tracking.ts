import * as LegacyLocation from 'expo-location';
import { GeofencingHandle, Location, LocationProfile, LocationScope, LocationUpdatesHandle } from 'expo-location/next';
import { Platform } from 'react-native';

import { append } from './log';
import { MOTION_TASK } from './tasks';

const GEOFENCE_RADIUS_M = 150;
const locationUpdates = new LocationUpdatesHandle();

export type ProofProfile = 'lowPower' | 'default';
const geofencing = new GeofencingHandle();

export type StartResult =
  | { ok: true }
  | { ok: false; reason: 'foreground-denied' | 'background-not-always' | 'services-off' };

function refuse(reason: Exclude<StartResult, { ok: true }>['reason']): StartResult {
  append({ source: 'ui', detail: `start refused: ${reason}` });
  return { ok: false, reason };
}

/** A step that may fail without stopping the session; the outcome is logged either way. */
async function optional(label: string, step: () => Promise<unknown>): Promise<void> {
  try {
    await step();
    append({ source: 'ui', detail: `${label}: ok` });
  } catch (error) {
    append({ source: 'error', detail: `${label}: ${error instanceof Error ? error.message : String(error)}` });
  }
}

export async function start(profile: ProofProfile): Promise<StartResult> {
  const foreground = await Location.requestForegroundPermissions();
  if (!foreground.granted) return refuse('foreground-denied');
  const background = await Location.requestBackgroundPermissions();
  if (background.scope !== LocationScope.ALWAYS) return refuse('background-not-always');
  if (!Location.hasLocationServicesEnabled()) return refuse('services-off');

  if (Platform.OS === 'android') {
    // Android only: the permission lets the foreground-service notification show.
    await optional('notification permission', async () => {
      const { granted } = await Location.requestNotificationPermissions();
      if (!granted) throw new Error('denied (tracking continues without a visible notification)');
    });
    await optional('background session', () =>
      Location.ensureBackgroundSessionStarted({
        notificationTitle: 'Locoray proof',
        notificationBody: 'Recording positions for the device test',
        stopOnTaskRemoved: false,
      })
    );
  }

  locationUpdates.withProfile(profile === 'lowPower' ? LocationProfile.LOW_POWER : LocationProfile.DEFAULT);
  await locationUpdates.start();
  append({ source: 'ui', detail: `position delivery: started (${profile} profile)` });

  await optional('geofence', async () => {
    const position = await Location.getPosition();
    if (!position) throw new Error('no current position');
    await geofencing.start([{ identifier: 'proof-origin', ...position.coordinates, radius: GEOFENCE_RADIUS_M }]);
  });
  await optional('motion activity', async () => {
    const { granted } = await LegacyLocation.requestMotionActivityPermissionsAsync();
    if (!granted) throw new Error('permission denied');
    await LegacyLocation.startMotionActivityUpdatesAsync(MOTION_TASK);
  });
  return { ok: true };
}

export async function stop(): Promise<void> {
  await optional('stop motion activity', async () => {
    if (await LegacyLocation.hasStartedMotionActivityUpdatesAsync(MOTION_TASK)) {
      await LegacyLocation.stopMotionActivityUpdatesAsync(MOTION_TASK);
    }
  });
  await optional('stop geofence', () => geofencing.stop());
  await optional('stop position delivery', () => locationUpdates.stop());
  if (Platform.OS === 'android') await optional('stop background session', () => Location.stopBackgroundSession());
}

export function isStarted(): Promise<boolean> {
  return locationUpdates.hasStarted();
}
