import type { Engine, EnginePosition } from './engine.js';
import { LocorayError, type CurrentPositionOptions, type DesiredAccuracy } from './types.js';

/** A fix may be this much older than asked for: device and satellite clocks differ a little. */
const CLOCK_TOLERANCE_MS = 5_000;
const ATTEMPTS_PER_SAMPLE = 3;

export interface PositionOptions {
  samples: number;
  timeoutMs: number;
  maximumAgeMs: number;
  /** `undefined`: persist while tracking is on. */
  persist: boolean | undefined;
  extras: Record<string, unknown> | null;
}

const invalid = (message: string): LocorayError => new LocorayError('invalid-argument', message);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function copyExtras(extras: unknown): Record<string, unknown> | null {
  if (extras === undefined) return null;
  if (!isPlainObject(extras)) throw invalid('extras must be a plain object');
  try {
    const copy: unknown = JSON.parse(JSON.stringify(extras));
    if (isPlainObject(copy)) return copy;
  } catch {
    // Reported below.
  }
  throw invalid('extras must be serialisable to JSON');
}

export function checkPositionOptions(options: CurrentPositionOptions = {}): PositionOptions {
  const given: unknown = options;
  if (!isPlainObject(given)) throw invalid('options must be an object');
  const { samples = 1, timeout = 30, maximumAge = 0, persist, extras } = options;
  if (!Number.isInteger(samples) || samples < 1 || samples > 10) throw invalid('samples must be an integer from 1 to 10');
  if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 300) {
    throw invalid('timeout must be a number of seconds above 0 and up to 300');
  }
  if (!Number.isFinite(maximumAge) || maximumAge < 0) throw invalid('maximumAge must be a number of milliseconds, 0 or more');
  if (persist !== undefined && typeof persist !== 'boolean') throw invalid('persist must be true or false');
  return { samples, timeoutMs: timeout * 1000, maximumAgeMs: maximumAge, persist, extras: copyExtras(extras) };
}

/** Whether a fix belongs to a request made at `requestedAt` that accepts `maximumAgeMs`. */
export const isFreshEnough = (position: EnginePosition, requestedAt: number, maximumAgeMs: number) =>
  position.timestamp >= requestedAt - maximumAgeMs - CLOCK_TOLERANCE_MS;

const isSameFix = (a: EnginePosition, b: EnginePosition) => a.timestamp === b.timestamp
  && a.coords.latitude === b.coords.latitude && a.coords.longitude === b.coords.longitude;

const accuracyOf = ({ coords }: EnginePosition) => coords.accuracy ?? Infinity;

/** Collects samples under one deadline and returns the most accurate one. */
export async function samplePosition(
  engine: Engine, accuracy: DesiredAccuracy, options: PositionOptions, onError: (error: unknown) => void,
): Promise<EnginePosition> {
  const startedAt = engine.now();
  const deadline = startedAt + options.timeoutMs;
  const samples: EnginePosition[] = [];
  for (let attempt = 0; attempt < options.samples * ATTEMPTS_PER_SAMPLE; attempt += 1) {
    const timeoutMs = deadline - engine.now();
    if (samples.length === options.samples || timeoutMs <= 0) break;
    try {
      const maximumAgeMs = samples.length === 0 ? options.maximumAgeMs : 0;
      const position = await engine.getPosition({ accuracy, timeoutMs, maximumAgeMs });
      if (position !== null && isFreshEnough(position, startedAt, options.maximumAgeMs)
        && !samples.some((sample) => isSameFix(sample, position))) samples.push(position);
    } catch (error) {
      onError(error);
    }
  }
  const [first, ...others] = samples;
  if (first === undefined) throw new LocorayError('position-unavailable', 'No position arrived in time.');
  return others.reduce((best, sample) => (accuracyOf(sample) < accuracyOf(best) ? sample : best), first);
}
