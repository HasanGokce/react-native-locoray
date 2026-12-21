import type { DebugNotification, Engine } from './engine.js';
import type { BackgroundEvent, EventMap, EventName, Location, ResolvedConfig } from './types.js';

/** How long an error stays quiet after it was shown. */
const REPEAT_MS = 10 * 60_000;

/** Shows the developer what Locoray does (`debug`). No method throws, and none waits for the OS. */
export interface Debug {
  isActive(): boolean;
  /** Called for every event before app code, whether or not the app listens. */
  event<K extends EventName>(name: K, params: EventMap[K]): void;
  error(message: string): void;
  show(title: string, text: string): void;
  /** Resolves when the notifications of this moment are done. Each is waited for only once. */
  idle(): Promise<void>;
}

/** Local time. The position's own, which can be older than the notification. */
const clock = (timestamp: number) => new Date(timestamp).toTimeString().slice(0, 8);

/** Never coordinates: a notification can be read on a locked phone. */
const summary = ({ coords: { accuracy }, timestamp }: Location) =>
  `${accuracy === null ? 'accuracy unknown' : `±${Math.round(accuracy)} m`}, ${clock(timestamp)}`;

function describe({ name, params }: BackgroundEvent): [title: string, text: string] | null {
  switch (name) {
    case 'enabledchange':
      return params ? ['tracking on', 'Positions are recorded.'] : ['tracking off', 'No positions are recorded.'];
    case 'motionchange': return [params.isMoving ? 'moving' : 'stationary', summary(params.location)];
    case 'heartbeat': return ['heartbeat', summary(params.location)];
    case 'geofence': return [`geofence ${params.action}`, params.identifier];
    case 'providerchange':
      return ['location access changed', `Services ${params.enabled ? 'on' : 'off'}, `
        + `permission ${params.authorization}, ${params.precise ? 'precise' : 'approximate'}.`];
    default: return null;
  }
}

/** `log` receives why a notification could not be shown; it must not come back here as an error. */
export function createDebug(
  engine: Engine, getConfig: () => ResolvedConfig | undefined, log: (message: string) => void,
): Debug {
  /** Recorded since this process began. */
  let positions = 0;
  let pending = new Set<Promise<void>>();
  const reported = new Map<string, number>();

  const isActive = () => {
    const debug = getConfig()?.debug;
    return debug === 'always' || (debug === true && engine.isDevelopment);
  };

  const isRepeated = (message: string): boolean => {
    const now = engine.now();
    for (const [earlier, at] of reported) if (Math.abs(now - at) >= REPEAT_MS) reported.delete(earlier);
    if (reported.has(message)) return true;
    reported.set(message, now);
    return false;
  };

  const post = async (notification: DebugNotification): Promise<void> => {
    try {
      await engine.notify(notification);
    } catch (error) {
      const message = `a debug notification could not be shown: ${error instanceof Error ? error.message : String(error)}`;
      if (!isRepeated(message)) log(message);
    }
  };

  const send = (title: string, text: string, replaces: string | null) => {
    const posted: Promise<void> = post({ title: `Locoray debug: ${title}`, text, replaces })
      .then(() => { pending.delete(posted); });
    pending.add(posted);
  };

  return {
    isActive,
    event(name, params) {
      if (!isActive()) return;
      const event = { name, params } as BackgroundEvent;
      if (event.name === 'location') {
        positions += 1;
        send(`position ${positions}`, summary(event.params), 'position');
        return;
      }
      const message = describe(event);
      if (message !== null) send(...message, null);
    },
    error(message) {
      if (isActive() && !isRepeated(message)) send('error', message, null);
    },
    show(title, text) {
      if (isActive()) send(title, text, null);
    },
    async idle() {
      // Taken over, so that one that hangs cannot hold up the events after this one.
      const posts = pending;
      pending = new Set();
      await Promise.all(posts);
    },
  };
}
