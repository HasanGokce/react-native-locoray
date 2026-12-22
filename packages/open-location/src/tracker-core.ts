import { createDebug, type Debug } from './debug.js';
import { createDelivery, type Delivery } from './delivery.js';
import type { Engine, EngineEvent, EnginePosition, Region } from './engine.js';
import { crossGeofence } from './geofences.js';
import { isHeartbeatDue, scheduleHeartbeat } from './heartbeat.js';
import { createLocation, createLocationQueue, type LocationQueue } from './location-queue.js';
import {
  lastRecorded, markRecorded, onActivity, onPosition, onRegionExit, onTick, startMotion,
  type FixSource, type MotionSettings, type MotionState,
} from './motion.js';
import { advanceOdometer } from './odometer.js';
import { isWorthSaving, parseState, type PersistedState, type Tracking } from './persisted-state.js';
import { isFreshEnough } from './tracker-position.js';
import {
  allOff, allUnknown, applyRegistrations, hold, isOff, nothingRegistered, setKnown, wantedRegistrations,
  wasRetriedWithin, type RegistrationKey,
} from './tracker-registrations.js';
import {
  LocorayError,
  type Activity, type EventMap, type EventName, type Location, type LocationEvent, type LogLevel, type MotionTrigger,
  type ProviderState,
} from './types.js';

const SECOND_MS = 1000;
/** A last fix this young stands for the current position in a motion change or a crossing. */
const RECENT_FIX_MS = 60 * SECOND_MS;
/** Expo ends an Android background job after 15 s (read in its source, unverified). */
const EVENT_POSITION_TIMEOUT_MS = 10 * SECOND_MS;
const HEARTBEAT_FIX_MS = 10 * SECOND_MS;
/** How often delivery is restarted when it reports errors but is still registered. */
const DELIVERY_RESTART_MS = 15 * 60 * SECOND_MS;

const REMEMBERED_REGIONS = 20;

const LOG_LEVELS: readonly LogLevel[] = ['off', 'error', 'info', 'verbose'];
const NO_ACTIVITY: Activity = { type: 'unknown', confidence: 0 };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** `denied` and `notDetermined` stop tracking just like switched-off location services. */
export const hasPermission = ({ authorization }: ProviderState) =>
  authorization === 'always' || authorization === 'whenInUse';
const isBlocking = (provider: ProviderState) => !provider.enabled || !hasPermission(provider);

/** The newer fix. One from the future was made with a wrong clock and does not count. */
export function newerFix(last: EnginePosition | null, next: EnginePosition, now: number): EnginePosition {
  if (last === null || next.timestamp > last.timestamp) return next;
  return last.timestamp > now + RECENT_FIX_MS ? next : last;
}

export function startTracking(now: number, blocked: boolean, bootId: string | null): Tracking {
  return {
    bootId, blocked, motion: startMotion(now), changePending: false, lastFix: null, activity: NO_ACTIVITY, heartbeat: null,
  };
}

/**
 * The state, the lane that guards it and the handling of OS events. All methods except
 * `step`, `handle` and `log` may only be called inside a step.
 */
export class TrackerCore {
  readonly delivery: Delivery;
  readonly debug: Debug;
  readonly queue: LocationQueue;
  private state: PersistedState | null = null;
  /** The state as it was last read or written. */
  private saved: PersistedState | null = null;
  private loaded = false;
  /** Registrations while there is no state: leftovers of a state that cannot be read. */
  private orphans = allOff();
  private registerAgain = false;
  /** `stop()` was called while the state could not be read: turn off once it can. */
  private stopRequested = false;
  /** The internal regions this process has seen registered; all but the last were replaced. */
  private ownRegions: (string | null)[] = [];
  /** A position was requested in this step. Another could exceed the time of an OS job. */
  private hasRequestedPosition = false;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(readonly engine: Engine) {
    this.debug = createDebug(engine, () => this.state?.config, (message) => this.print('error', message));
    this.delivery = createDelivery((error, name) => this.log('error', `the app's ${name} handler failed: ${messageOf(error)}`));
    this.queue = createLocationQueue(engine.store, (error) => this.fail('old locations could not be removed', error));
  }

  // --- Lane -----------------------------------------------------------------------------

  /**
   * Runs one command or event after all earlier ones. App code is never awaited in here: a
   * handler that calls a Locoray method would wait for itself.
   *
   * `intent` matters only while the state cannot be read: `stop` still stops the OS.
   */
  step<T>(task: (isColdStart: boolean) => Promise<T>, intent?: 'start' | 'stop'): Promise<T> {
    const run = this.tail.then(async () => {
      this.hasRequestedPosition = false;
      if (intent === 'start') this.stopRequested = false;
      let isColdStart: boolean;
      try {
        isColdStart = await this.load();
      } catch (error) {
        if (intent === 'stop') await this.stopUnread();
        else if (this.stopRequested) await this.stopOrphans(false);
        throw error;
      }
      try {
        return await task(isColdStart);
      } finally {
        await this.settle();
      }
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  /** For the engine: resolves when the event is stored and the app is done with it. */
  async handle(event: EngineEvent): Promise<void> {
    try {
      await this.step((isColdStart) => this.onEvent(event, isColdStart));
    } catch (error) {
      this.fail(`the ${event.type} event could not be handled`, error);
    }
    await this.delivery.idle();
    // Last: an error of the app's handler is shown too.
    await this.debug.idle();
  }

  /** For the developer first, because app code can throw or block. */
  emit<K extends EventName>(name: K, params: EventMap[K]): void {
    this.debug.event(name, params);
    this.delivery.emit(name, params);
  }

  /** Messages never contain coordinates. */
  log(level: Exclude<LogLevel, 'off'>, message: string): void {
    if (level === 'error') this.debug.error(message);
    this.print(level, message);
  }

  private print(level: Exclude<LogLevel, 'off'>, message: string): void {
    // Without a config nobody chose a level, and an unreadable state must not go unnoticed.
    const chosen = this.state?.config.logLevel ?? 'error';
    if (LOG_LEVELS.indexOf(level) > LOG_LEVELS.indexOf(chosen)) return;
    try {
      this.engine.log(level, message);
    } catch {
      // Logging is best effort.
    }
  }

  fail(what: string, error: unknown): void {
    this.log('error', `${what}: ${messageOf(error)}`);
  }

  // --- State ----------------------------------------------------------------------------

  get isConfigured(): boolean {
    return this.state !== null;
  }

  get current(): PersistedState {
    if (this.state === null) throw new LocorayError('not-ready', 'Call ready() first.');
    return this.state;
  }

  /** `null` while tracking is off or blocked. */
  get active(): Readonly<Tracking> | null {
    const tracking = this.state?.tracking ?? null;
    return tracking?.blocked ? null : tracking;
  }

  private get motionSettings(): MotionSettings {
    return { platform: this.engine.platform, ...this.current.config };
  }

  /** Changes memory only; the step saves at its end. */
  update(patch: Partial<PersistedState>): void {
    this.state = { ...this.current, ...patch };
  }

  private track(patch: Partial<Tracking>): void {
    const { tracking } = this.current;
    if (tracking !== null) this.update({ tracking: { ...tracking, ...patch } });
  }

  /** For commands: rejects and restores the previous state when `next` cannot be stored. */
  async replace(next: PersistedState): Promise<void> {
    const previous = this.state;
    this.state = next;
    try {
      await this.write(next);
    } catch (error) {
      this.state = previous;
      throw error;
    }
  }

  private async write(state: PersistedState): Promise<void> {
    await this.engine.store.writeState(JSON.stringify(state));
    this.saved = state;
  }

  /** For events: memory stays ahead when the write fails, and a later step tries again. */
  private async save(): Promise<void> {
    if (this.state === null || !isWorthSaving(this.saved, this.state)) return;
    try {
      await this.write(this.state);
    } catch (error) {
      this.fail('the state could not be saved', error);
    }
  }

  /** The commit order of every record: insert, state, events. A failed insert changes nothing. */
  async store(location: Location, next: Partial<PersistedState>, emit: () => void): Promise<void> {
    await this.queue.add(location, this.current.config, this.engine.now());
    this.update(next);
    await this.save();
    this.log('verbose', `recorded a location (${location.event ?? 'position'})`);
    emit();
  }

  // --- Cold start -----------------------------------------------------------------------

  /** Stops everything although nobody knows what is registered, and remembers the wish. */
  private async stopUnread(): Promise<void> {
    this.stopRequested = true;
    // Whatever the state will say about registrations is no longer true.
    this.registerAgain = true;
    this.orphans = allUnknown();
    await this.stopOrphans(true);
  }

  /** Returns true for the first step of this JavaScript context that could read the state. */
  private async load(): Promise<boolean> {
    if (this.loaded) return false;
    const json = await this.engine.store.readState();
    this.loaded = true;
    if (json === null) return true;
    try {
      this.saved = parseState(json);
    } catch (error) {
      this.fail('the stored state cannot be used, call ready() again', error);
      this.orphans = allUnknown();
      await this.stopOrphans(true);
      return true;
    }
    this.state = this.saved;
    this.rememberOwnRegion();
    await this.resume();
    return true;
  }

  /** Decides whether tracking goes on in this new process. */
  private async resume(): Promise<void> {
    const { config, tracking, registered } = this.current;
    if (tracking === null) return;
    if (this.stopRequested) {
      await this.turnOff();
      return;
    }
    if (config.stopOnTerminate) {
      this.log('info', 'the app was closed and stopOnTerminate is on: tracking stops');
      await this.turnOff();
      return;
    }
    const bootId = await this.readBootId();
    if (bootId === null) {
      if (!config.startOnBoot) this.log('info', 'startOnBoot: false cannot be honoured, the device boot is unknown');
    } else if (bootId !== tracking.bootId) {
      if (!config.startOnBoot && tracking.bootId !== null) {
        this.log('info', 'the device was restarted and startOnBoot is off: tracking stops');
        await this.turnOff();
        return;
      }
      // The OS may have dropped its registrations with the reboot (unverified).
      if (tracking.bootId !== null) this.registerAgain = true;
      this.track({ bootId });
    }
    const { positions } = registered.known;
    if (positions !== null && positions !== 'unknown' && !(await this.isDelivering())) this.registerAgain = true;
  }

  async readBootId(): Promise<string | null> {
    try {
      const bootId = await this.engine.getBootId();
      return bootId.supported ? bootId.value : null;
    } catch (error) {
      this.fail('the device boot could not be read', error);
      return null;
    }
  }

  private async isDelivering(): Promise<boolean> {
    try {
      return await this.engine.isDeliveringPositions();
    } catch (error) {
      this.fail('position delivery could not be checked', error);
      return false;
    }
  }

  // --- OS registrations -----------------------------------------------------------------

  /** The end of every step. Never throws. */
  private async settle(): Promise<void> {
    if (this.state === null) return;
    if (this.registerAgain) {
      this.registerAgain = false;
      this.update({ registered: allUnknown() });
    }
    await this.reconcile(false);
    await this.save();
  }

  /** Makes the OS match the state. Failures are logged, returned and tried again later. */
  async reconcile(force: boolean): Promise<Map<RegistrationKey, unknown>> {
    const { engine, current } = this;
    const wanted = wantedRegistrations(current, engine.platform, engine.now(), () => engine.createUuid());
    const { registrations, errors } = await applyRegistrations(engine, current.registered, wanted, force);
    if (registrations !== current.registered) this.update({ registered: registrations });
    this.rememberOwnRegion();
    for (const [key, error] of errors) this.fail(`the ${key} registration failed`, error);
    return errors;
  }

  private rememberOwnRegion(): void {
    const { internal } = this.current.registered.known;
    if (internal === 'unknown') return;
    const identifier = internal?.identifier ?? null;
    if (identifier !== this.ownRegions.at(-1)) this.ownRegions = [...this.ownRegions, identifier].slice(-REMEMBERED_REGIONS);
  }

  /** For `ready()`: the next reconcile registers everything, whatever is known. */
  renewRegistrations(): void {
    this.registerAgain = true;
  }

  /** The registrations to begin with when `ready()` creates the first state. */
  get leftovers(): typeof this.orphans {
    return this.orphans;
  }

  private async stopOrphans(force: boolean): Promise<void> {
    const { registrations, errors } = await applyRegistrations(this.engine, this.orphans, nothingRegistered, force);
    this.orphans = registrations;
    for (const [key, error] of errors) this.fail(`the ${key} registration could not be stopped`, error);
  }

  /** An event came from something that should be off: stop it again, at most once a minute. */
  private async distrust(key: RegistrationKey): Promise<void> {
    if (this.state !== null) {
      this.update({ registered: setKnown(this.state.registered, key, 'unknown') });
      return;
    }
    this.orphans = setKnown(this.orphans, key, 'unknown');
    await this.stopOrphans(false);
  }

  /** Returns the error of a failed state write; tracking is off in any case. */
  async turnOff(): Promise<unknown> {
    this.registerAgain = false;
    // Unknown, so that every OS stop is attempted.
    this.update({ tracking: null, registered: allUnknown() });
    let failure: unknown = null;
    try {
      await this.write(this.current);
    } catch (error) {
      failure = error;
    }
    this.log('info', 'tracking is off');
    this.emit('enabledchange', false);
    await this.reconcile(true);
    return failure;
  }

  // --- Provider -------------------------------------------------------------------------

  /** Reads the provider unless it was reported, and blocks or resumes tracking accordingly. */
  async checkProvider(reported: ProviderState | null, position: EnginePosition | null = null): Promise<{ usedPosition: boolean }> {
    let provider = reported;
    try {
      provider ??= await this.engine.getProviderState();
    } catch (error) {
      this.fail('the provider state could not be read', error);
      return { usedPosition: false };
    }
    await this.observeProvider(provider);
    if (!this.current.tracking?.blocked || isBlocking(provider)) return { usedPosition: false };
    return { usedPosition: await this.unblock(position) };
  }

  /** Stores and reports a difference; the first observation is stored silently. */
  async observeProvider({ enabled, authorization, precise }: ProviderState): Promise<void> {
    const provider: ProviderState = { enabled, authorization, precise };
    const { provider: previous, tracking } = this.current;
    const isChange = previous === null || previous.enabled !== enabled
      || previous.authorization !== authorization || previous.precise !== precise;
    if (isChange) this.update({ provider });
    if (tracking !== null && !tracking.blocked && isBlocking(provider)) {
      this.track({ blocked: true, heartbeat: null });
      this.reportBlocked();
    } else if (tracking !== null && previous !== null && previous.authorization !== authorization) {
      // What the OS accepted under the old permission may not work in the background.
      this.registerAgain = true;
    }
    if (!isChange) return;
    await this.save();
    if (previous !== null) this.emit('providerchange', provider);
  }

  reportBlocked(): void {
    this.log('info', 'tracking is blocked: location services or the permission are missing');
    this.debug.show('tracking blocked', 'Location services or the permission are missing.');
  }

  /** Tracking begins again as moving. Returns whether `position` was recorded. */
  private async unblock(position: EnginePosition | null): Promise<boolean> {
    const { tracking } = this.current;
    if (tracking === null) return false;
    this.log('info', 'tracking is no longer blocked');
    this.debug.show('tracking resumed', 'Location is available again.');
    const motion = startMotion(this.engine.now());
    if (tracking.motion.isMoving) {
      this.track({ blocked: false, motion });
      return false;
    }
    const cause = position ?? await this.findPosition(RECENT_FIX_MS, EVENT_POSITION_TIMEOUT_MS);
    // No baseline: how far the device went while blocked is unknown.
    const source = position === null ? 'requested' : 'stream';
    await this.switchMotion({ ...tracking, blocked: false, motion: this.withFix(motion, cause, source) }, cause, this.current.odometer);
    return position !== null;
  }

  // --- Positions ------------------------------------------------------------------------

  /**
   * The last fix if it is young enough, else a new one, else the last fix after all. Only
   * the first call in a step can ask for a new one.
   */
  async findPosition(maximumAgeMs: number, timeoutMs: number): Promise<EnginePosition | null> {
    const last = this.current.tracking?.lastFix ?? null;
    const requestedAt = this.engine.now();
    if (last !== null && Math.abs(requestedAt - last.timestamp) < maximumAgeMs) return last;
    if (this.hasRequestedPosition) return last;
    this.hasRequestedPosition = true;
    try {
      const position = await this.engine.getPosition({
        accuracy: this.current.config.desiredAccuracy, timeoutMs, maximumAgeMs: 0,
      });
      // The platform may answer with an old position. Take it only over an even older one.
      if (position !== null && (isFreshEnough(position, requestedAt, 0)
        || (last !== null && position.timestamp > last.timestamp))) return position;
    } catch (error) {
      this.fail('no position', error);
    }
    return last;
  }

  /** The odometer after travelling from the last recorded position to this one. */
  travelled(motion: MotionState, position: EnginePosition): number {
    const from = lastRecorded(motion);
    const { odometer } = this.current;
    return from !== null && position.timestamp >= from.timestamp
      ? advanceOdometer(odometer, from, position.coords) : odometer;
  }

  /** `ahead`: how much of the odometer was travelled after this position, for a late one. */
  private async record(
    tracking: Tracking, position: EnginePosition, odometer: number, event: LocationEvent | null,
    emit: (location: Location) => void, ahead = 0, trigger: MotionTrigger | null = null,
  ): Promise<void> {
    const location = createLocation({
      uuid: this.engine.createUuid(), position, isMoving: tracking.motion.isMoving,
      activity: tracking.activity, odometer: Math.max(0, odometer - ahead), event, trigger,
    });
    const lastFix = newerFix(tracking.lastFix, position, this.engine.now());
    await this.store(location, { odometer, tracking: { ...tracking, lastFix } }, () => { emit(location); });
  }

  /** `tracking` already has the new motion state. */
  private async switchMotion(
    tracking: Tracking, position: EnginePosition | null, odometer: number, trigger: MotionTrigger | null = null,
  ): Promise<void> {
    const { isMoving } = tracking.motion;
    const heartbeat = isMoving ? null
      : tracking.heartbeat ?? scheduleHeartbeat(this.engine.now(), this.current.config.heartbeatInterval);
    if (position === null) {
      this.update({ tracking: { ...tracking, heartbeat, changePending: true } });
      this.log('info', 'the motion state changed; it is reported with the next position');
      return;
    }
    const next = { ...tracking, heartbeat, changePending: false, motion: markRecorded(tracking.motion, position) };
    await this.record(next, position, odometer, 'motionchange', (location) => {
      this.log('info', isMoving ? `the device is moving${trigger ? ` (noticed by ${trigger})` : ''}` : 'the device is stationary');
      this.emit('location', location);
      this.emit('motionchange', { isMoving, location });
    }, 0, isMoving ? trigger : null);
  }

  /** For a motion change that a position did not cause. `motion` is the new state. */
  async changeMotion(motion: MotionState, position: EnginePosition | null, trigger: MotionTrigger | null = null): Promise<void> {
    const { tracking } = this.current;
    if (tracking === null) return;
    const odometer = position === null ? this.current.odometer : this.travelled(tracking.motion, position);
    await this.switchMotion({ ...tracking, motion }, position, odometer, trigger);
  }

  /** Lets a new moving state know the position it was recorded with. */
  private withFix(motion: MotionState, position: EnginePosition | null, source: FixSource): MotionState {
    if (position === null) return motion;
    const step = onPosition(motion, position, this.motionSettings, source);
    return step.change === null ? step.state : motion;
  }

  private async startMoving(motion: MotionState, trigger: MotionTrigger): Promise<void> {
    const position = await this.findPosition(RECENT_FIX_MS, EVENT_POSITION_TIMEOUT_MS);
    await this.changeMotion(this.withFix(motion, position, 'requested'), position, trigger);
  }

  private async onPosition(position: EnginePosition, source: FixSource): Promise<void> {
    const tracking = this.active;
    if (tracking === null) return;
    const step = onPosition(tracking.motion, position, this.motionSettings, source);
    const next = { ...tracking, motion: step.state };
    const emit = (location: Location) => { this.emit('location', location); };
    if (step.late !== undefined) {
      const { detour, remaining } = step.late;
      await this.record(next, position, this.current.odometer + detour, null, emit, remaining);
    } else if (step.change !== null || tracking.changePending) {
      // A pending change was noticed earlier, by something else.
      await this.switchMotion(next, position, this.travelled(tracking.motion, position), step.change === true ? 'position' : null);
    } else if (step.record) {
      await this.record(next, position, this.travelled(tracking.motion, position), null, emit);
    } else {
      this.track({ motion: step.state, lastFix: newerFix(tracking.lastFix, position, this.engine.now()) });
    }
  }

  // --- Deadlines ------------------------------------------------------------------------

  /** Time passed: is the device stationary now? */
  private async checkStop(): Promise<void> {
    let tracking = this.active;
    if (tracking === null) return;
    let step = onTick(tracking.motion, this.engine.now(), this.motionSettings);
    if (step.change === null) {
      this.track({ motion: step.state });
      return;
    }
    const position = await this.findPosition(RECENT_FIX_MS, EVENT_POSITION_TIMEOUT_MS);
    if (position !== null) {
      // The process may have slept through a journey: a new fix decides before the clock does.
      await this.onPosition(position, 'requested');
      tracking = this.active;
      if (tracking === null) return;
      step = onTick(tracking.motion, this.engine.now(), this.motionSettings);
      if (step.change === null) return;
    }
    await this.changeMotion(step.state, position);
  }

  private async checkHeartbeat(): Promise<void> {
    const tracking = this.active;
    const { heartbeatInterval } = this.current.config;
    if (tracking === null || tracking.motion.isMoving
      || !isHeartbeatDue(tracking.heartbeat, this.engine.now(), heartbeatInterval)) return;
    const position = await this.findPosition(HEARTBEAT_FIX_MS, EVENT_POSITION_TIMEOUT_MS);
    // First, so that no failure below can stop the following heartbeats.
    const heartbeat = scheduleHeartbeat(this.engine.now(), heartbeatInterval);
    this.track({ heartbeat });
    if (position === null) {
      this.log('info', 'a heartbeat was skipped: no position');
      return;
    }
    const step = onPosition(tracking.motion, position, this.motionSettings, 'requested');
    if (step.change !== null || tracking.changePending) {
      await this.onPosition(position, 'requested');
      return;
    }
    const next = { ...tracking, heartbeat, motion: step.state };
    await this.record(next, position, this.current.odometer, 'heartbeat', (location) => {
      this.emit('location', location);
      this.emit('heartbeat', { location });
    });
  }

  // --- Events ---------------------------------------------------------------------------

  private async onEvent(event: EngineEvent, isColdStart: boolean): Promise<void> {
    if (this.state === null) {
      const key = sourceOf(event);
      if (key !== null) await this.distrust(key);
      return;
    }
    switch (event.type) {
      case 'provider':
        await this.checkProvider(event.provider);
        break;
      case 'position': {
        if (isColdStart || this.current.tracking?.blocked) {
          const { usedPosition } = await this.checkProvider(null, event.position);
          if (usedPosition) return;
        }
        if (this.active === null) return this.distrust('positions');
        // Before any deadline: after a long sleep the position tells more than the clock.
        await this.onPosition(event.position, 'stream');
        return this.checkHeartbeat();
      }
      case 'geofence':
        if (isColdStart) await this.checkProvider(null);
        if (this.active === null) return this.distrust(event.group);
        if (event.group === 'app') await this.onCrossing(event.identifier, event.inside, event.timestamp);
        else if (!event.inside) await this.onOwnRegionExit(event.identifier);
        return this.checkHeartbeat();
      case 'activity':
        if (isColdStart) await this.checkProvider(null);
        if (this.active === null) return this.distrust('activity');
        await this.onActivity(event.activity, event.timestamp);
        break;
      case 'powersave':
        if (isColdStart) await this.checkProvider(null);
        await this.onPowerSave(event.enabled);
        break;
      case 'wake':
        if (this.current.tracking === null) return this.distrust('wake');
        // It is used up, and may have come early.
        this.update({ registered: setKnown(this.current.registered, 'wake', null) });
        await this.checkProvider(null);
        break;
      case 'error':
        this.log('error', `the OS reported a ${event.source} error: ${event.message}`);
        // Android may tell only here that location services were switched off (unverified).
        if (isColdStart || event.source === 'position' || event.source === 'geofence') await this.checkProvider(null);
        await this.onLost(event.source);
        break;
    }
    await this.checkStop();
    await this.checkHeartbeat();
  }

  private async onLost(source: Extract<EngineEvent, { type: 'error' }>['source']): Promise<void> {
    // Expo also reports a missing signal as an error. Delivery goes on by itself then, and
    // restarting it every minute would only cost battery.
    if (source === 'position' && this.active !== null
      && wasRetriedWithin(this.current.registered, 'positions', this.engine.now(), DELIVERY_RESTART_MS)
      && await this.isDelivering()) return;
    const keys: readonly RegistrationKey[] =
      source === 'geofence' ? ['app', 'internal'] : [source === 'position' ? 'positions' : source];
    let { registered } = this.current;
    for (const key of keys) {
      if (!isOff(registered, key)) registered = setKnown(registered, key, 'unknown');
    }
    this.update({ registered });
  }

  private async onActivity(activity: Activity, timestamp: number): Promise<void> {
    const before = this.active;
    if (before === null) return;
    const current: Activity = { type: activity.type, confidence: activity.confidence };
    this.track({ activity: current });
    if (current.type !== before.activity.type) {
      await this.save();
      this.emit('activitychange', current);
    }
    const step = onActivity(before.motion, current, timestamp, this.motionSettings);
    if (step.change === true) await this.startMoving(step.state, 'activity');
    // The stop deadline is checked right after this, for every event.
    else if (step.change === null) this.track({ motion: step.state });
  }

  private async onPowerSave(enabled: boolean): Promise<void> {
    if (this.current.powerSave === enabled) return;
    this.update({ powerSave: enabled });
    await this.save();
    this.emit('powersavechange', enabled);
  }

  private async onOwnRegionExit(identifier: string): Promise<void> {
    const tracking = this.active;
    const { internal } = this.current.registered.known;
    // Late news of a region that has a successor says nothing about that one.
    if (tracking === null || this.ownRegions.slice(0, -1).includes(identifier)) return;
    if (internal === null || internal === 'unknown' || internal.identifier !== identifier) {
      await this.onForeignRegionExit();
      return;
    }
    try {
      const step = onRegionExit(tracking.motion, this.engine.now());
      if (step.change !== null) {
        await this.startMoving(step.state, 'region');
      } else {
        this.track({ motion: step.state });
        const position = await this.findPosition(RECENT_FIX_MS, EVENT_POSITION_TIMEOUT_MS);
        if (position !== null) await this.onPosition(position, 'requested');
      }
    } finally {
      if (this.engine.platform === 'ios') this.renewOwnRegion(tracking.lastFix, internal);
    }
  }

  /**
   * Probably the process was killed between registering this region and saving that. The OS
   * has nothing left to report then, so the region is registered again: at once, and then
   * at most once a minute in the same place.
   * The exit alone proves no movement; a position can.
   */
  private async onForeignRegionExit(): Promise<void> {
    this.update({ registered: setKnown(this.current.registered, 'internal', 'unknown') });
    const position = await this.findPosition(RECENT_FIX_MS, EVENT_POSITION_TIMEOUT_MS);
    if (position !== null) await this.onPosition(position, 'requested');
  }

  /**
   * iOS needs a new region after an exit. Without a new fix it would be the one the device
   * just left, and its exit could be reported again at once, so that waits a minute.
   */
  private renewOwnRegion(fixBefore: EnginePosition | null, exited: Region): void {
    const { registered, tracking } = this.current;
    const hasNewFix = tracking !== null && tracking.lastFix !== fixBefore;
    this.update({
      registered: hasNewFix ? setKnown(registered, 'internal', null) : hold(registered, 'internal', this.engine.now(), exited),
    });
  }

  private async onCrossing(identifier: string, inside: boolean, timestamp: number): Promise<void> {
    const { entries, action } = crossGeofence(this.current.geofences, identifier, inside);
    const geofence = entries.find((entry) => entry.geofence.identifier === identifier)?.geofence;
    if (action === null || geofence === undefined) {
      this.update({ geofences: entries });
      return;
    }
    const found = await this.findPosition(RECENT_FIX_MS, EVENT_POSITION_TIMEOUT_MS);
    if (found !== null && this.active?.changePending) await this.onPosition(found, 'requested');
    const tracking = this.active;
    if (tracking === null) return;
    const { latitude, longitude, radius } = geofence;
    const position = found ?? {
      timestamp, coords: { latitude, longitude, accuracy: radius, altitude: null, speed: null, heading: null },
    };
    const location = createLocation({
      uuid: this.engine.createUuid(), position, isMoving: tracking.motion.isMoving,
      activity: tracking.activity, odometer: this.current.odometer, event: 'geofence',
    });
    const lastFix = found === null ? tracking.lastFix : newerFix(tracking.lastFix, found, this.engine.now());
    await this.store(location, { geofences: entries, tracking: { ...tracking, lastFix } }, () => {
      this.emit('geofence', { identifier, action, location });
    });
  }
}

/** The registration an event comes from. */
function sourceOf(event: EngineEvent): RegistrationKey | null {
  switch (event.type) {
    case 'position': return 'positions';
    case 'geofence': return event.group;
    case 'activity': return 'activity';
    case 'wake': return 'wake';
    default: return null;
  }
}
