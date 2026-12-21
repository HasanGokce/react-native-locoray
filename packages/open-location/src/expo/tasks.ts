import { BackgroundTaskResult } from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import type { EngineEvent, RegionGroup } from '../engine.js';
import { toActivity, toGeofence, toPosition } from './mapping.js';

export const POSITION_TASK = 'LocorayPosition';
export const ACTIVITY_TASK = 'LocorayActivity';
export const WAKE_TASK = 'LocorayWake';
/**
 * Expo accepts only ASCII letters and digits here. Android also limits the task name, a slash
 * and the region identifier to 100 characters together, so keep these short.
 */
export const REGION_TASKS: Readonly<Record<RegionGroup, string>> = { app: 'LocorayApp', internal: 'LocorayInternal' };

/** Never rejects; resolves when the core has finished with the event. */
export type Emit = (event: EngineEvent) => Promise<void>;
type ErrorSource = Extract<EngineEvent, { type: 'error' }>['source'];

/**
 * Must run synchronously while the bundle loads. Expo's own `defineLocationTask` and
 * `defineGeofencingTask` do not wait for their callback, so the OS could end the task, and the
 * process, before the core has stored the event. These executors resolve only after that.
 */
export function defineTasks(emit: Emit): void {
  const define = (name: string, source: ErrorSource, convert: (data: unknown) => EngineEvent | null) => {
    TaskManager.defineTask(name, async ({ data, error }) => {
      if (error) {
        await emit({ type: 'error', source, message: error.message });
        return;
      }
      await emit(convert(data) ?? { type: 'error', source, message: `Expo sent unreadable ${source} data` });
    });
  };

  define(POSITION_TASK, 'position', (data) => {
    const position = toPosition(data);
    return position && { type: 'position', position };
  });
  const defineRegions = (group: RegionGroup) => {
    define(REGION_TASKS[group], 'geofence', (data) => {
      const event = toGeofence(data);
      return event && { type: 'geofence', group, ...event };
    });
  };
  defineRegions('app');
  defineRegions('internal');
  define(ACTIVITY_TASK, 'activity', (data) => {
    const event = toActivity(data);
    return event && { type: 'activity', ...event };
  });
  TaskManager.defineTask(WAKE_TASK, async () => {
    await emit({ type: 'wake' });
    return BackgroundTaskResult.Success;
  });
}
