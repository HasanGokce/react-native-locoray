export type LogRow = {
  ts: number;
  source: 'position' | 'geofence' | 'activity' | 'error' | 'ui';
  appState: 'active' | 'background' | 'headless';
  detail: string;
};
export type Summary = {
  total: number;
  bySource: Record<string, number>;
  headless: number;
  longestPositionGapMs: number;
  lastPositionAgoMs: number | null;
};
export function summarize(rows: LogRow[], now: number): Summary;
export function capRows(count: number, max: number): number;
