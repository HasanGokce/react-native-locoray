import { mergeConfig, resolveConfig } from './config.js';
import type { Engine, Support } from './engine.js';
import { addGeofences, listGeofences, removeGeofence, type GeofenceEntry } from './geofences.js';
import { rescheduleHeartbeat } from './heartbeat.js';
import { createLocation } from './location-queue.js';
import { lastRecorded, markRecorded, setPace } from './motion.js';
import { createState, type PersistedState } from './persisted-state.js';
import { hasPermission, newerFix, startTracking, TrackerCore } from './tracker-core.js';
import { checkPositionOptions, samplePosition } from './tracker-position.js';
import { allUnknown } from './tracker-registrations.js';
import {
  LocorayError,
  type CurrentPositionOptions, type Geofence, type Location, type LocorayApi, type PermissionKind,
  type ProviderState, type ResolvedConfig, type State,
} from './types.js';

const RECENT_FIX_MS = 60_000;
const POSITION_TIMEOUT_MS = 10_000;
const PERMISSION_KINDS: readonly PermissionKind[] = ['location', 'backgroundLocation', 'notifications'];

function toState({ config, tracking, odometer }: PersistedState): State {
  return {
    ...mergeConfig(config, {}), enabled: tracking !== null, isMoving: tracking?.motion.isMoving ?? false, odometer,
  };
}

function valueOf<T>(support: Support<T>): T {
  if (!support.supported) throw new LocorayError('unsupported', support.reason);
  return support.value;
}

function requirePermission(provider: ProviderState): void {
  if (!hasPermission(provider)) throw new LocorayError('permission-denied', 'The location permission is missing.');
}

export function createLocoray(engine: Engine): LocorayApi {
  const core = new TrackerCore(engine);
  engine.setEventHandler((event) => core.handle(event));

  /** A step that needs `ready()` to have been called, by this process or an earlier one. */
  const step = <T>(task: (state: PersistedState) => Promise<T>, intent?: 'start' | 'stop'): Promise<T> =>
    core.step(() => task(core.current), intent);

  /** Stores a new config; `settle` at the end of the step brings the OS in line. */
  const applyConfig = async (state: PersistedState, config: ResolvedConfig): Promise<void> => {
    const { config: previous, tracking } = state;
    const heartbeat = tracking === null || previous.heartbeatInterval === config.heartbeatInterval
      ? tracking?.heartbeat ?? null
      : rescheduleHeartbeat(tracking.heartbeat, engine.now(), previous.heartbeatInterval, config.heartbeatInterval);
    await core.replace({
      ...state,
      config,
      tracking: tracking === null ? null : { ...tracking, heartbeat },
      // A change by the app is applied now, also when an earlier attempt just failed.
      registered: { ...state.registered, attempts: {} },
    });
    if (previous.maxRecords !== config.maxRecords || previous.maxDaysToPersist !== config.maxDaysToPersist) {
      try {
        await core.queue.count(config, engine.now());
      } catch (error) {
        core.fail('the new retention could not be applied', error);
      }
    }
  };

  // --- start and stop -------------------------------------------------------------------

  /** Counts `stop()` calls, so that one can cancel a `start()` that waits for a dialog. */
  let stops = 0;

  const readUsableProvider = async (): Promise<ProviderState> => {
    const provider = await engine.getProviderState();
    await core.observeProvider(provider);
    requirePermission(provider);
    return provider;
  };

  const turnOn = async (provider: ProviderState): Promise<void> => {
    const bootId = await core.readBootId();
    core.update({ tracking: startTracking(engine.now(), !provider.enabled, bootId) });
    const errors = await core.reconcile(true);
    try {
      for (const key of ['session', 'positions'] as const) if (errors.has(key)) throw errors.get(key);
      await core.replace(core.current);
    } catch (error) {
      core.update({ tracking: null, registered: allUnknown() });
      await core.reconcile(true);
      throw error;
    }
    core.log('info', 'tracking is on');
    core.emit('enabledchange', true);
    if (core.active === null) core.reportBlocked();
  };

  const start = async (): Promise<State> => {
    const stopsBefore = stops;
    const alreadyOn = await step(async (state) => {
      if (state.tracking === null) {
        await readUsableProvider();
        return null;
      }
      // The session may have been refused while the app was in the background.
      const { known } = state.registered;
      core.update({ registered: { known: { ...known, session: 'unknown' }, attempts: {} } });
      await core.reconcile(true);
      return toState(core.current);
    }, 'start');
    if (alreadyOn !== null && !core.debug.isActive()) return alreadyOn;

    // Outside the lane: a dialog can stay open for as long as the user likes.
    if (alreadyOn === null) {
      try {
        await engine.requestPermission('motion');
      } catch (error) {
        core.fail('the motion permission could not be requested', error);
      }
    }
    if (core.debug.isActive()) {
      try {
        await engine.requestPermission('debugNotifications');
      } catch (error) {
        core.fail('the notification permission could not be requested', error);
      }
    }
    return step(async (state) => {
      if (state.tracking === null && stops === stopsBefore) await turnOn(await readUsableProvider());
      return toState(core.current);
    });
  };

  const stop = (): Promise<State> => {
    stops += 1;
    return step(async (state) => {
      if (state.tracking !== null) {
        const failure = await core.turnOff();
        if (failure !== null) throw failure;
      } else {
        await core.reconcile(true);
      }
      return toState(core.current);
    }, 'stop');
  };

  // --- Geofences ------------------------------------------------------------------------

  const setGeofences = async (state: PersistedState, geofences: readonly GeofenceEntry[]): Promise<void> => {
    if (geofences === state.geofences) return;
    core.update({ geofences });
    const errors = core.active === null ? null : await core.reconcile(true);
    try {
      if (errors?.has('app')) throw errors.get('app');
      await core.replace(core.current);
    } catch (error) {
      core.update({ geofences: state.geofences });
      if (core.active !== null) await core.reconcile(true);
      throw error;
    }
  };

  const add = (geofences: Geofence[]) =>
    step((state) => setGeofences(state, addGeofences(state.geofences, geofences, engine.platform)));
  /** A region the OS keeps is stopped by a later step; its events are ignored until then. */
  const remove = (keep: (state: PersistedState) => readonly GeofenceEntry[]) => step(async (state) => {
    const geofences = keep(state);
    if (geofences !== state.geofences) await core.replace({ ...state, geofences });
  });

  // --- Position -------------------------------------------------------------------------

  const getCurrentPosition = async (input?: CurrentPositionOptions): Promise<Location> => {
    const options = checkPositionOptions(input);
    const accuracy = await step(async ({ config }) => config.desiredAccuracy);
    const provider = await engine.getProviderState();
    requirePermission(provider);
    if (!provider.enabled) throw new LocorayError('position-unavailable', 'Location services are switched off.');
    // Outside the lane, so that tracking goes on meanwhile.
    const position = await samplePosition(engine, accuracy, options, (error) => core.fail('a sample failed', error));

    return step(async (state) => {
      const { active } = core;
      const persist = options.persist ?? state.tracking !== null;
      const baseline = active === null ? null : lastRecorded(active.motion);
      // A cached fix from before the last record would count the same way twice.
      const isNews = baseline === null || position.timestamp > baseline.timestamp;
      const moving = persist && active?.motion.isMoving && isNews ? active : null;
      const odometer = moving === null ? state.odometer : core.travelled(moving.motion, position);
      const location = createLocation({
        uuid: engine.createUuid(),
        position,
        isMoving: state.tracking?.motion.isMoving ?? false,
        activity: state.tracking?.activity ?? { type: 'unknown', confidence: 0 },
        odometer,
        event: null,
        extras: options.extras,
      });
      if (!persist) return location;
      const next = moving === null ? {}
        : {
          odometer,
          tracking: {
            ...moving,
            lastFix: newerFix(moving.lastFix, position, engine.now()),
            motion: markRecorded(moving.motion, position),
          },
        };
      await core.store(location, next, () => { core.emit('location', location); });
      return location;
    });
  };

  const changePace = (isMoving: boolean): Promise<void> => step(async () => {
    if (typeof isMoving !== 'boolean') throw new LocorayError('invalid-argument', 'changePace needs true or false.');
    const { active } = core;
    if (active === null) throw new LocorayError('not-tracking', 'Tracking is off or blocked.');
    const isChange = active.motion.isMoving !== isMoving;
    const isRecent = active.lastFix !== null && Math.abs(engine.now() - active.lastFix.timestamp) < RECENT_FIX_MS;
    let position = isRecent ? active.lastFix : null;
    if (isChange) position = await core.findPosition(RECENT_FIX_MS, POSITION_TIMEOUT_MS);
    const { state } = setPace(active.motion, isMoving, engine.now(), position);
    if (isChange) await core.changeMotion(state, position);
    else core.update({ tracking: { ...active, motion: state } });
  });

  const { delivery, queue } = core;
  return {
    ready: async (input) => {
      const config = resolveConfig(input);
      return core.step(async () => {
        if (core.isConfigured) await applyConfig(core.current, config);
        else await core.replace(createState(config, core.leftovers));
        await core.checkProvider(null);
        if (core.current.tracking !== null) core.renewRegistrations();
        return toState(core.current);
      });
    },
    setConfig: (patch) => step(async (state) => {
      await applyConfig(state, mergeConfig(state.config, patch));
      return toState(core.current);
    }),
    start,
    stop,
    getState: () => step(async (state) => toState(state)),

    getCurrentPosition,
    changePace,

    getLocations: (options) => step(({ config }) => queue.list(options, config, engine.now())),
    getCount: () => step(({ config }) => queue.count(config, engine.now())),
    destroyLocation: (uuid) => step(() => queue.destroy(uuid)),
    destroyLocations: () => step(() => queue.destroyAll()),

    getOdometer: () => step(async ({ odometer }) => odometer),
    resetOdometer: () => step((state) => core.replace({ ...state, odometer: 0 })),

    addGeofence: (geofence) => add([geofence]),
    addGeofences: add,
    removeGeofence: (identifier) => remove(({ geofences }) => removeGeofence(geofences, identifier)),
    removeGeofences: () => remove(({ geofences }) => (geofences.length === 0 ? geofences : [])),
    getGeofences: () => step(async ({ geofences }) => listGeofences(geofences)),

    getProviderState: () => engine.getProviderState(),
    async requestPermission(kind) {
      if (!PERMISSION_KINDS.includes(kind)) {
        throw new LocorayError('invalid-argument', `kind must be one of ${PERMISSION_KINDS.join(', ')}`);
      }
      const rationale = kind === 'backgroundLocation'
        ? await core.step(async () => (core.isConfigured ? core.current.config.backgroundPermissionRationale : undefined))
        : undefined;
      await engine.requestPermission(kind === 'notifications' && core.debug.isActive() ? 'debugNotifications' : kind, rationale);
      try {
        await core.step(async () => { if (core.isConfigured) await core.checkProvider(null); });
      } catch (error) {
        // The request itself was made, which is all this method promises.
        core.fail('the provider could not be checked', error);
      }
    },
    isPowerSaveMode: async () => valueOf(await engine.isPowerSaveMode()),
    isIgnoringBatteryOptimizations: async () => valueOf(await engine.isIgnoringBatteryOptimizations()),
    openBatterySettings: async () => valueOf(await engine.openBatterySettings()),

    defineBackgroundTask: (handler) => delivery.defineBackgroundTask(handler),

    onLocation: (callback) => delivery.listen('location', callback),
    onMotionChange: (callback) => delivery.listen('motionchange', callback),
    onActivityChange: (callback) => delivery.listen('activitychange', callback),
    onProviderChange: (callback) => delivery.listen('providerchange', callback),
    onHeartbeat: (callback) => delivery.listen('heartbeat', callback),
    onGeofence: (callback) => delivery.listen('geofence', callback),
    onEnabledChange: (callback) => delivery.listen('enabledchange', callback),
    onPowerSaveChange: (callback) => delivery.listen('powersavechange', callback),
  };
}
