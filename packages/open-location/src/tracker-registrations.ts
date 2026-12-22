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

/** The last attempt to renew a registration that was unknown, or that failed. */
interface Attempt {
  at: number;
  /** Failures in a row. */
  failures: number;
  tried: Registered[RegistrationKey];
}

export interface Registrations {
  /** What the OS has now; `unknown` after a failure, an error or an unexpected event. */
  readonly known: Readonly<{ [K in RegistrationKey]: Registered[K] | 'unknown' }>;
  /** Limits how often the same registration is tried again. */
  readonly attempts: Readonly<Partial<Record<RegistrationKey, Attempt>>>;
}

const MINUTE_MS = 60_000;
const RETRY_MS = MINUTE_MS;
/** The wait after no failure, one, two, and any more in a row. */
const BACKOFF_MS = [RETRY_MS, RETRY_MS, 5 * MINUTE_MS] as const;
const LONGEST_BACKOFF_MS = 15 * MINUTE_MS;
const BLOCKED_WAKE_MS = 15 * MINUTE_MS;

/**
 * In the order they are started: Android wants the foreground service first. The region comes
 * before the delivery, because iOS may suspend the app as soon as the delivery asks for less.
 */
export const registrationKeys: readonly RegistrationKey[] =
  ['session', 'internal', 'positions', 'app', 'activity', 'wake'];

export const nothingRegistered: Readonly<Registered> = Object.freeze({
  session: null, positions: null, app: [], internal: null, activity: false, wake: null,
});

export const allOff = (): Registrations => ({ known: nothingRegistered, attempts: {} });

export const allUnknown = (): Registrations => ({
  known: {
    session: 'unknown', positions: 'unknown', app: 'unknown', internal: 'unknown', activity: 'unknown', wake: 'unknown',
  },
  attempts: {},
});

export function setKnown<K extends RegistrationKey>(
  registrations: Registrations, key: K, value: Registrations['known'][K],
): Registrations {
  if (registrations.known[key] === value) return registrations;
  return { ...registrations, known: { ...registrations.known, [key]: value } };
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export const isOff = ({ known }: Registrations, key: RegistrationKey) => same(known[key], nothingRegistered[key]);

function withAttempt(registrations: Registrations, key: RegistrationKey, attempt: Attempt): Registrations {
  return { ...registrations, attempts: { ...registrations.attempts, [key]: attempt } };
}

/** Marks a registration as unknown and does not try the same one again for a while. */
export function hold<K extends RegistrationKey>(
  registrations: Registrations, key: K, now: number, tried: Registered[K],
): Registrations {
  const failures = registrations.attempts[key]?.failures ?? 0;
  return withAttempt(setKnown(registrations, key, 'unknown'), key, { at: now, failures, tried });
}

const holdEnd = ({ at, failures }: Attempt) => at + (BACKOFF_MS[failures] ?? LONGEST_BACKOFF_MS);

/** Locoray's region has a new identifier each time and follows the device. */
function isSameAttempt(key: RegistrationKey, attempt: Attempt, wanted: Registered): boolean {
  const { tried, failures } = attempt;
  const region = wanted.internal;
  if (key !== 'internal' || region === null) return same(tried, wanted[key]);
  if (tried === null || typeof tried !== 'object' || !('radius' in tried)) return false;
  // One the OS refuses would be refused at every other place too.
  return failures > 0 || (tried.radius === region.radius && distanceBetween(tried, region) < region.radius);
}

function isHeld(attempt: Attempt | undefined, key: RegistrationKey, wanted: Registered, now: number): boolean {
  // An attempt in the future was made before the clock moved back.
  return attempt !== undefined && attempt.at <= now && now < holdEnd(attempt) && isSameAttempt(key, attempt, wanted);
}

/** Whether an unknown registration was tried again within the last `period`. */
export function wasRetriedWithin({ attempts }: Registrations, key: RegistrationKey, now: number, period: number): boolean {
  const attempt = attempts[key];
  return attempt !== undefined && attempt.at <= now && now - attempt.at < period;
}

/** The end of the first hold on something the OS should have. */
function nextRetry({ known, attempts }: Registrations, wanted: Registered): number | null {
  return nextWake(...registrationKeys.map((key) => {
    const attempt = attempts[key];
    const isWaiting = key !== 'wake' && known[key] === 'unknown' && !same(wanted[key], nothingRegistered[key]);
    return isWaiting && attempt !== undefined ? holdEnd(attempt) : null;
  }));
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
 * limit and begins it again, for calls the app made itself.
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
    const attempt = registrations.attempts[key];
    if (known === 'unknown' && !force && isHeld(attempt, key, wanted, engine.now())) continue;
    const tried = wanted[key];
    const failures = attempt?.failures ?? 0;
    try {
      await register(engine, key, wanted);
      registrations = setKnown(registrations, key, tried);
      // Also after a success: the OS may accept it and report an error right after.
      if (failures > 0 || (known === 'unknown' && !force)) {
        registrations = withAttempt(registrations, key, { at: engine.now(), failures: 0, tried });
      }
    } catch (error) {
      errors.set(key, error);
      registrations = withAttempt(setKnown(registrations, key, 'unknown'), key,
        { at: engine.now(), failures: force ? 1 : failures + 1, tried });
    }
  }
  return { registrations, errors };
}
