import { distanceBetween, type Point } from './geo.js';

/**
 * Adds the distance from `previous` to `next` (metres). Without a previous point, or when the
 * distance is not a finite number, the odometer stays as it is. It never goes down.
 */
export function advanceOdometer(odometer: number, previous: Point | null, next: Point): number {
  const current = Number.isFinite(odometer) && odometer > 0 ? odometer : 0;
  if (previous === null) return current;
  const distance = distanceBetween(previous, next);
  return Number.isFinite(distance) && distance > 0 ? current + distance : current;
}
