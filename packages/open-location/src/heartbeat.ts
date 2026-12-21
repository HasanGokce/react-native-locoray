/** When the next heartbeat is due. Plain data, so it can be stored with the core's state. */
export interface HeartbeatState {
  /** Epoch milliseconds. */
  dueAt: number;
}

// Whole milliseconds: adding a fraction to an epoch time is not exact.
const toMilliseconds = (seconds: number) => Math.round(seconds * 1000);

/** The first heartbeat, or the next one after a heartbeat at `now`. */
export function scheduleHeartbeat(now: number, intervalSeconds: number): HeartbeatState {
  return { dueAt: now + toMilliseconds(intervalSeconds) };
}

export function isHeartbeatDue(
  state: HeartbeatState | null, now: number, intervalSeconds: number,
): boolean {
  if (state === null) return false;
  // More than one interval ahead means the clock moved backwards: beat now, not hours later.
  return now >= state.dueAt || state.dueAt - now > toMilliseconds(intervalSeconds);
}

/** Applies a new interval and keeps the time since the last heartbeat. */
export function rescheduleHeartbeat(
  state: HeartbeatState | null, now: number, previousSeconds: number, nextSeconds: number,
): HeartbeatState | null {
  if (state === null) return null;
  const previous = toMilliseconds(previousSeconds);
  // The clock moved backwards, so the time since the last heartbeat is unknown: stay due.
  if (state.dueAt - now > previous) return { dueAt: now };
  return { dueAt: state.dueAt - previous + toMilliseconds(nextSeconds) };
}

/** The earliest deadline, or `null` when there is none. */
export function nextWake(...deadlines: (number | null)[]): number | null {
  const set = deadlines.filter((deadline) => deadline !== null);
  return set.length === 0 ? null : Math.min(...set);
}
