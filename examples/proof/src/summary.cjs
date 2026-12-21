/**
 * Pure helpers over wake-log rows. No Expo imports, so they run under the Node test runner.
 *
 * @typedef {{ ts: number, source: 'position'|'geofence'|'activity'|'error'|'ui', appState: 'active'|'background'|'headless', detail: string }} LogRow
 */

/**
 * @param {LogRow[]} rows in any order
 * @param {number} now epoch milliseconds
 */
function summarize(rows, now) {
  const bySource = {};
  let headless = 0;
  for (const row of rows) {
    bySource[row.source] = (bySource[row.source] ?? 0) + 1;
    if (row.appState === 'headless') headless += 1;
  }
  const positions = rows.filter((row) => row.source === 'position').map((row) => row.ts).sort((a, b) => a - b);
  let longestPositionGapMs = 0;
  for (let i = 1; i < positions.length; i += 1) {
    longestPositionGapMs = Math.max(longestPositionGapMs, positions[i] - positions[i - 1]);
  }
  const last = positions[positions.length - 1];
  return {
    total: rows.length,
    bySource,
    headless,
    longestPositionGapMs,
    lastPositionAgoMs: last === undefined ? null : now - last,
  };
}

/** How many of the oldest rows to delete so that at most `max` remain. */
function capRows(count, max) {
  return Math.max(0, count - max);
}

module.exports = { summarize, capRows };
