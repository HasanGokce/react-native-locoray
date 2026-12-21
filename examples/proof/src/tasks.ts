import * as LegacyLocation from 'expo-location';
import { defineGeofencingTask, defineLocationTask } from 'expo-location/next';
import * as TaskManager from 'expo-task-manager';

import { append } from './log';

export const MOTION_TASK = 'locoray-proof-motion';

defineLocationTask({
  onPosition: (position) => {
    const { latitude, longitude } = position.coordinates;
    const accuracy = position.horizontalAccuracy === null ? '?' : Math.round(position.horizontalAccuracy);
    append({ source: 'position', detail: `${latitude.toFixed(5)},${longitude.toFixed(5)} ±${accuracy}m` });
  },
  onError: (error) => append({ source: 'error', detail: `position: ${error.message}` }),
});

defineGeofencingTask({
  onEvent: (event) => append({ source: 'geofence', detail: `${event.identifier} ${event.state}` }),
  onError: (error) => append({ source: 'error', detail: `geofence: ${error.message}` }),
});

TaskManager.defineTask<{ activity: LegacyLocation.MotionActivityObject }>(MOTION_TASK, async ({ data, error }) => {
  if (error) {
    append({ source: 'error', detail: `activity: ${error.message}` });
    return;
  }
  const active = Object.entries(data.activity.activities)
    .filter(([, state]) => state.detected)
    .map(([type]) => type);
  append({ source: 'activity', detail: active.join('+') || 'none' });
});
