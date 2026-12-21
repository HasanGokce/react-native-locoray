import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { createQueue, messageOf } from './async.js';
import { WAKE_TASK, type Emit } from './tasks.js';

/** `setTimeout` fires at once for a longer delay. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;
/** The shortest interval the platforms accept, in minutes. */
const TASK_INTERVAL_MIN = 15;

/**
 * One timer, exact while JavaScript timers run, plus a periodic OS background task for when
 * they do not. When the OS runs that task is up to the OS (unverified).
 */
export function createWake(emit: Emit): (at: number | null) => Promise<void> {
  const inOrder = createQueue();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wanted = false;
  /** `undefined`: not known, because an earlier process may have registered it. */
  let registered: boolean | undefined;
  let reported = false;

  const arm = (at: number) => {
    const delay = Math.max(0, at - Date.now());
    timer = setTimeout(() => {
      if (delay > LONGEST_TIMER_MS) arm(at);
      else void emit({ type: 'wake' });
    }, Math.min(delay, LONGEST_TIMER_MS));
  };

  // The task is touched only when it becomes wanted or unwanted, so that its interval can run
  // out. One registered by an earlier process needs no new registration: Expo restores saved
  // tasks when the process starts and schedules them itself. Android then keeps work that is
  // already queued; iOS submits a new request, so there each process start begins the interval
  // again and nothing here can prevent that. (Read in Expo's source; unverified on devices.)
  const syncTask = async () => {
    try {
      registered ??= await TaskManager.isTaskRegisteredAsync(WAKE_TASK);
      if (registered === wanted) return;
      if (!wanted) {
        await BackgroundTask.unregisterTaskAsync(WAKE_TASK);
        registered = false;
        return;
      }
      if (await BackgroundTask.getStatusAsync() !== BackgroundTask.BackgroundTaskStatus.Available) {
        throw new Error('background tasks are not available; only the in-process timer will wake Locoray');
      }
      await BackgroundTask.registerTaskAsync(WAKE_TASK, { minimumInterval: TASK_INTERVAL_MIN });
      registered = true;
    } catch (error) {
      if (reported) return;
      reported = true;
      // Not awaited: the core may be waiting for `setWake` inside its own event handler.
      void emit({ type: 'error', source: 'wake', message: messageOf(error) });
    }
  };

  return (at) => {
    clearTimeout(timer);
    wanted = at !== null;
    if (at !== null) arm(at);
    return inOrder(syncTask);
  };
}
