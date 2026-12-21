import {
  LocorayError,
  type BackgroundEvent, type BackgroundHandler, type EventMap, type EventName, type Subscription,
} from './types.js';

/** Brings each event to the app: to its listeners, or to the background task without any. */
export interface Delivery {
  listen<K extends EventName>(name: K, callback: (params: EventMap[K]) => void): Subscription;
  /** The latest handler replaces the earlier one for every event emitted from then on. */
  defineBackgroundTask(handler: BackgroundHandler): void;
  /** Calls listeners before it returns; only queues the background task. Never throws. */
  emit<K extends EventName>(name: K, params: EventMap[K]): void;
  /**
   * Resolves when no background task call is running or queued and no listener's promise is
   * pending. Never await it from a method that app code can call: a handler or listener
   * that awaits the method would wait for itself.
   */
  idle(): Promise<void>;
}

type Listener<K extends EventName> = { callback: (params: EventMap[K]) => void };
type Listeners = { [K in EventName]: Set<Listener<K>> };

function isThenable(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function';
}

export function createDelivery(
  onError: (error: unknown, eventName: EventName) => void,
): Delivery {
  const listeners: Listeners = {
    location: new Set(),
    motionchange: new Set(),
    activitychange: new Set(),
    providerchange: new Set(),
    heartbeat: new Set(),
    geofence: new Set(),
    enabledchange: new Set(),
    powersavechange: new Set(),
  };
  let backgroundHandler: BackgroundHandler | null = null;
  /** Settles after the last queued handler call. It never rejects. */
  let queue: Promise<void> = Promise.resolve();

  /** Unfinished work only: each promise removes itself, as tracking can run for days. */
  const pending = new Set<Promise<void>>();

  /** `work` must not reject. */
  const track = (work: Promise<void>) => {
    const tracked: Promise<void> = work.then(() => { pending.delete(tracked); });
    pending.add(tracked);
  };

  const report = (error: unknown, name: EventName) => {
    try {
      onError(error, name);
    } catch {
      // Reporting is best effort and must not stop delivery.
    }
  };

  const runHandler = async (handler: BackgroundHandler, name: EventName, payload: string) => {
    try {
      const event: BackgroundEvent = { name, params: JSON.parse(payload) };
      const result: unknown = handler(event);
      if (!isThenable(result)) {
        throw new LocorayError(
          'invalid-argument',
          'The background task must return a promise, otherwise its work can be cut off.',
        );
      }
      await result;
    } catch (error) {
      report(error, name);
    }
  };

  return {
    listen(name, callback) {
      // A new object each time, so the same function can be subscribed twice.
      const listener = { callback };
      listeners[name].add(listener);
      return { remove: () => { listeners[name].delete(listener); } };
    },

    defineBackgroundTask(handler) {
      if (typeof handler !== 'function') {
        throw new LocorayError('invalid-argument', 'defineBackgroundTask needs a function.');
      }
      backgroundHandler = handler;
    },

    emit<K extends EventName>(name: K, params: EventMap[K]) {
      const receivers = [...listeners[name]];
      const handler = backgroundHandler;
      if (receivers.length === 0 && handler === null) return;

      let payload: string;
      try {
        // JSON, like the stored location: a live event and its record hold the same values.
        payload = JSON.stringify(params);
      } catch (error) {
        report(error, name);
        return;
      }

      for (const { callback } of receivers) {
        try {
          const result: unknown = callback(JSON.parse(payload));
          if (isThenable(result)) {
            track(Promise.resolve(result).then(
              () => undefined,
              (error: unknown) => { report(error, name); },
            ));
          }
        } catch (error) {
          report(error, name);
        }
      }
      if (receivers.length === 0 && handler !== null) {
        queue = queue.then(() => runHandler(handler, name, payload));
        track(queue);
      }
    },

    async idle() {
      while (pending.size > 0) await Promise.all(pending);
    },
  };
}
