import type { DeliveryRequest, Engine, Region, SessionOptions } from './engine.js';
import { distanceBetween, type Point } from './geo.js';
import { toRegions } from './geofences.js';
import { nextWake } from './heartbeat.js';
import { stopDeadline } from './motion.js';
import type { PersistedState } from './persisted-state.js';

/** Everything Locoray asks the OS for. */
export interface Registered {
  session: SessionOptions | null;
  positions: DeliveryRequest | null;
  /** The app's geofences. */
  app: Region[];
  /** Locoray's own region. */
  internal: Region | null;
  activity: boolean;
  wake: number | null;
}

export type RegistrationKey = keyof Registered;

export interface Registrations {
  /** What the OS has now; `unknown` after a failure, an error or an unexpected event. */
  readonly known: Readonly<{ [K in RegistrationKey]: Registered[K] | 'unknown' }>;
  /** An unknown registration is not tried again before this time. */
  readonly holdUntil: Readonly<Partial<Record<RegistrationKey, number>>>;
}

const MINUTE_MS = 60_000;
const RETRY_MS = MINUTE_MS;
const BLOCKED_WAKE_MS = 15 * MINUTE_MS;

/** In the order they are started: Android wants the foreground service first. */
export const registrationKeys: readonly RegistrationKey[] =
  ['session', 'positions', 'app', 'internal', 'activity', 'wake'];

export const nothingRegistered: Readonly<Registered> = Object.freeze({
  session: null, positions: null, app: [], internal: null, activity: false, wake: null,
});

export const allOff = (): Registrations => ({ known: nothingRegistered, holdUntil: {} });

export const allUnknown = (): Registrations => ({
  known: {
    session: 'unknown', positions: 'unknown', app: 'unknown', internal: 'unknown', activity: 'unknown', wake: 'unknown',
  },
  holdUntil: {},
});

export function setKnown<K extends RegistrationKey>(
  registrations: Registrations, key: K, value: Registrations['known'][K],
): Registrations {
  if (registrations.known[key] === value) return registrations;
  return { ...registrations, known: { ...registrations.known, [key]: value } };
}

/** Marks a registration as unknown and leaves it alone for a while. */
export function hold(registrations: Registrations, key: RegistrationKey, now: number): Registrations {
  const { known, holdUntil } = setKnown(registrations, key, 'unknown');
  return { known, holdUntil: { ...holdUntil, [key]: now + RETRY_MS } };
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export const isOff = ({ known }: Registrations, key: RegistrationKey) => same(known[key], nothingRegistered[key]);

/** A hold further ahead than one interval was written before the clock moved back. */
const isHeld = (until: number | undefined, now: number) =>
  until !== undefined && now < until && until - now <= RETRY_MS;

/** Whether an unknown registration was tried again within the last `period`. */
export function wasRetriedWithin({ holdUntil }: Registrations, key: RegistrationKey, now: number, period: number): boolean {
  const until = holdUntil[key];
  return until !== undefined && now - (until - RETRY_MS) < period && until - now <= RETRY_MS;
}

/** The end of the first hold on something the OS should have. */
function nextRetry({ known, holdUntil }: Registrations, wanted: Registered): number | null {
  return nextWake(...registrationKeys.map((key) => (
    key !== 'wake' && known[key] === 'unknown' && !same(wanted[key], nothingRegistered[key]) ? holdUntil[key] ?? null : null)));
}

/** Keeps a wake that is already set within the next `delay`, otherwise sets one that far ahead. */
const wakeWithin = (known: number | null | 'unknown', now: number, delay: number) =>
  (typeof known === 'number' && known > now && known <= now + delay ? known : now + delay);

function wantedRegion(
  state: PersistedState, platform: Engine['platform'], createId: () => string,
): Region | null {
  const { tracking, registered: { known: { internal } }, config: { stationaryRadius: radius } } = state;
  if (tracking === null || tracking.blocked) return null;
  const { isMoving, anchor } = tracking.motion;
  if (isMoving && platform === 'android') return null;

  const lastFix = tracking.lastFix?.coords ?? null;
  const centre: Point | null = isMoving ? lastFix : anchor ?? lastFix;
  if (centre === null) return null;
  const { latitude, longitude } = centre;
  if (internal !== null && internal !== 'unknown' && internal.radius === radius) {
    const isCurrent = isMoving
      ? distanceBetween(internal, centre) < radius
      : internal.latitude === latitude && internal.longitude === longitude;
    if (isCurrent) return internal;
  }
  // Always a new identifier, so that late events of the replaced region can be told apart.
  return { identifier: createId(), latitude, longitude, radius };
}

function wantedWake(state: PersistedState, platform: Engine['platform'], now: number): number | null {
  const { tracking, config, registered: { known: { wake } } } = state;
  if (tracking === null) return null;
  if (tracking.blocked) return wakeWithin(wake, now, BLOCKED_WAKE_MS);
  const deadline = nextWake(stopDeadline(tracking.motion, { platform, ...config }), tracking.heartbeat?.dueAt ?? null);
  // A deadline that already passed could not be handled in this step. Do not ask for a wake
  // at once, or a lasting failure would keep the device busy.
  return deadline === null || deadline > now ? deadline : wakeWithin(wake, now, RETRY_MS);
}

/** What the OS should have according to the state. */
export function wantedRegistrations(
  state: PersistedState, platform: Engine['platform'], now: number, createId: () => string,
): Registered {
  const { config, tracking, geofences } = state;
  if (tracking === null) return nothingRegistered;
  const { stopOnTerminate, notification } = config;
  const session: SessionOptions = notification ? { notification, stopOnTerminate } : { stopOnTerminate };
  const wake = wantedWake(state, platform, now);
  if (tracking.blocked) return { ...nothingRegistered, session, wake };

  const { isMoving } = tracking.motion;
  return {
    session,
    positions: {
      pace: isMoving ? 'moving' : 'stationary',
      accuracy: config.desiredAccuracy,
      keepAwake: platform === 'ios' && !isMoving && config.preventSuspend,
    },
    app: toRegions(geofences),
    internal: wantedRegion(state, platform, createId),
    activity: true,
    wake,
  };
}

function register(engine: Engine, key: RegistrationKey, wanted: Registered): Promise<unknown> {
  switch (key) {
    case 'session': return wanted.session ? engine.startSession(wanted.session) : engine.stopSession();
    case 'positions': return wanted.positions ? engine.startPositions(wanted.positions) : engine.stopPositions();
    case 'app': return engine.setRegions('app', wanted.app);
    case 'internal': return engine.setRegions('internal', wanted.internal ? [wanted.internal] : []);
    // `false` means there is no motion permission: nothing to retry.
    case 'activity': return wanted.activity ? engine.startActivity() : engine.stopActivity();
    case 'wake': return engine.setWake(wanted.wake);
  }
}

/**
 * Applies the differences. One failure does not stop the others. `force` ignores the retry
 * limit, for calls the app made itself.
 */
export async function applyRegistrations(
  engine: Engine, current: Registrations, target: Registered, force: boolean,
): Promise<{ registrations: Registrations; errors: Map<RegistrationKey, unknown> }> {
  const errors = new Map<RegistrationKey, unknown>();
  let registrations = current;
  let wanted = target;
  const order = wanted.session === null ? [...registrationKeys].reverse() : registrationKeys;
  for (const key of order) {
    // The wake comes last, when it is known what has to be tried again.
    if (key === 'wake') wanted = { ...target, wake: nextWake(target.wake, nextRetry(registrations, target)) };
    const known = registrations.known[key];
    if (same(known, wanted[key])) continue;
    if (known === 'unknown' && !force) {
      if (isHeld(registrations.holdUntil[key], engine.now())) continue;
      // Also when this succeeds: the OS may accept it and report an error right after.
      registrations = hold(registrations, key, engine.now());
    }
    try {
      await register(engine, key, wanted);
      registrations = setKnown(registrations, key, wanted[key]);
    } catch (error) {
      errors.set(key, error);
      registrations = hold(registrations, key, engine.now());
    }
  }
  return { registrations, errors };
}
