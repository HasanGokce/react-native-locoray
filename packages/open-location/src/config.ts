import { LocorayError } from './types.js';
import type {
  BackgroundPermissionRationale, Config, DesiredAccuracy, LogLevel, NotificationOptions, ResolvedConfig,
} from './types.js';

export const defaultConfig: Readonly<ResolvedConfig> = Object.freeze({
  desiredAccuracy: 'high',
  distanceFilter: 50,
  stopTimeout: 5,
  stationaryRadius: 150,
  heartbeatInterval: 900,
  preventSuspend: false,
  stopOnTerminate: false,
  startOnBoot: true,
  maxRecords: 1000,
  maxDaysToPersist: 3,
  logLevel: 'off',
  debug: false,
});

const fail = (message: string): never => {
  throw new LocorayError('invalid-argument', message);
};

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const accuracies: readonly DesiredAccuracy[] = ['high', 'balanced'];
const logLevels: readonly LogLevel[] = ['off', 'error', 'info', 'verbose'];

function oneOf<T extends string>(name: string, value: unknown, allowed: readonly T[]): T {
  const found = allowed.find((a) => a === value);
  if (found === undefined) return fail(`${name} must be one of ${allowed.map((a) => `'${a}'`).join(', ')}`);
  return found;
}

function bool(name: string, value: unknown): boolean {
  if (typeof value !== 'boolean') return fail(`${name} must be true or false`);
  return value;
}

function debugMode(name: string, value: unknown): boolean | 'always' {
  if (typeof value !== 'boolean' && value !== 'always') return fail(`${name} must be true, false or 'always'`);
  return value;
}

function num(name: string, value: unknown, min: number, max: number, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    return fail(`${name} must be ${integer ? 'an integer' : 'a number'} from ${min} to ${max}`);
  }
  return value;
}

function text(name: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') return fail(`${name} must be a non-empty string`);
  return value;
}

/** Checks the keys of a nested object, then reads each one with `text`. */
function strings<K extends string>(name: string, value: unknown, keys: readonly K[]): Record<K, string> {
  if (!isPlainObject(value)) return fail(`${name} must be an object with ${keys.join(', ')}`);
  for (const key of Object.keys(value)) {
    if (!keys.some((k) => k === key)) fail(`${name}.${key} is not a known option; allowed: ${keys.join(', ')}`);
  }
  const out = {} as Record<K, string>;
  for (const key of keys) out[key] = text(`${name}.${key}`, value[key]);
  return out;
}

const notification = (v: unknown): NotificationOptions => strings('notification', v, ['title', 'text']);
const rationale = (v: unknown): BackgroundPermissionRationale =>
  strings('backgroundPermissionRationale', v, ['title', 'message', 'positiveAction', 'negativeAction']);

/** Validates the options of `input` that are not `undefined` and returns them as a new object. */
function parse(input: unknown): Partial<Config> {
  if (!isPlainObject(input)) return fail('config must be an object');
  const out: Partial<Config> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    switch (key) {
      case 'desiredAccuracy': out.desiredAccuracy = oneOf(key, value, accuracies); break;
      case 'distanceFilter': out.distanceFilter = num(key, value, 0, 10000); break;
      case 'stopTimeout': out.stopTimeout = num(key, value, 1, 1440); break;
      case 'stationaryRadius': out.stationaryRadius = num(key, value, 50, 5000); break;
      case 'heartbeatInterval': out.heartbeatInterval = num(key, value, 60, 86400); break;
      case 'preventSuspend': out.preventSuspend = bool(key, value); break;
      case 'stopOnTerminate': out.stopOnTerminate = bool(key, value); break;
      case 'startOnBoot': out.startOnBoot = bool(key, value); break;
      case 'maxRecords': out.maxRecords = num(key, value, 1, 100000, true); break;
      case 'maxDaysToPersist': out.maxDaysToPersist = num(key, value, 1, 365); break;
      case 'notification': out.notification = notification(value); break;
      case 'backgroundPermissionRationale': out.backgroundPermissionRationale = rationale(value); break;
      case 'logLevel': out.logLevel = oneOf(key, value, logLevels); break;
      case 'debug': out.debug = debugMode(key, value); break;
      default: fail(`${key} is not a known config option`);
    }
  }
  return out;
}

/** For `ready()`: defaults plus the given options. */
export function resolveConfig(config: Config): ResolvedConfig {
  return { ...defaultConfig, ...parse(config) };
}

/** For `setConfig()`: `current` plus the given options. `notification` and the rationale are replaced whole. */
export function mergeConfig(current: ResolvedConfig, patch: Partial<Config>): ResolvedConfig {
  const base: ResolvedConfig = { ...current };
  if (current.notification) base.notification = { ...current.notification };
  if (current.backgroundPermissionRationale) base.backgroundPermissionRationale = { ...current.backgroundPermissionRationale };
  return { ...base, ...parse(patch) };
}
