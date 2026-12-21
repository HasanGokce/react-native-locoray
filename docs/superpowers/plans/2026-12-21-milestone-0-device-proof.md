# Milestone 0: Device Proof Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove on a physical Android phone and an iPhone that Expo SDK 59's own location API keeps tracking after the app is closed and after a reboot, before any Locoray v1 code is written.

**Architecture:** A throwaway Expo 59 app in `examples/proof` that uses only Expo packages (no Locoray code). Every background wake writes a row to a local SQLite log; one screen starts and stops tracking and shows the log and a summary. The owner runs a fixed checklist on real devices and the results decide which path the spec's milestone diagram takes.

**Tech Stack:** Expo SDK 59, React Native 0.89.1, `expo-location` and `expo-location/next`, `expo-task-manager`, `expo-sqlite`, `expo-sharing`, Bun 1.3.14, Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-21-locoray-v1-design.md` (section "Milestones", item 0, and diagram 8).

## Global Constraints

- Expo SDK 59 is the minimum; the proof app pins `expo ~59.0.5` and React Native `0.89.1`.
- Read `https://docs.expo.dev/versions/v59.0.0/sdk/location-next/` and `.../sdk/location/` before writing any call into Expo's location API. Do not write a signature from memory.
- Only Expo packages; nothing from `packages/open-location`.
- Bun only (`bun`, `bunx`); never `npm`, `npx` or `yarn`.
- Work on a branch `proof/expo-location-next` cut from an up-to-date `main`.
- Commit messages carry no co-author or tool attribution lines.
- The app is throwaway: no design polish, no i18n, English UI strings.
- Nothing is reported as proven unless it was seen on a physical device. Simulator results are labelled as such.

## Review Focus

1. Background permission granted only as "While using": Start must stop with a visible reason, not start a half-working session.
2. A background task fires before the UI has ever opened the database (headless start): the log must open the database itself and still record the row.
3. Notification permission denied on Android: tracking must still start and log.
4. Location services switched off while tracking: the error callback must be logged, not thrown.
5. The log grows for days during the stationary tests: it must be capped at 5000 rows, oldest dropped.

## File Structure

- `examples/proof/package.json`, `app.json`, `index.js`, `metro.config.js`: app shell, permissions and background modes through Expo's config plugins.
- `examples/proof/src/summary.cjs`: pure functions over log rows (no Expo imports), so they run under the Node test runner.
- `examples/proof/src/log.ts`: SQLite log (`append`, `read`, `clear`, cap).
- `examples/proof/src/tasks.ts`: the three background task definitions; imported first in `index.js`.
- `examples/proof/src/tracking.ts`: start and stop, permission checks.
- `examples/proof/App.tsx`: the single screen.
- `examples/proof/tests/summary.test.cjs`: unit tests.
- `docs/PROOF-RESULTS.md`: checklist and results table, filled in by the owner.
- `package.json` (root): add the workspace and test script.

---

### Task 1: Log summary logic and app shell

**Files:**
- Create: `examples/proof/package.json`, `examples/proof/app.json`, `examples/proof/index.js`, `examples/proof/metro.config.js`, `examples/proof/src/summary.cjs`, `examples/proof/tests/summary.test.cjs`
- Modify: `package.json` (root)

**Interfaces:**
- Produces: `summary.cjs` exports
  - `LogRow = { ts: number, source: 'position'|'geofence'|'activity'|'error'|'ui', appState: 'active'|'background'|'headless', detail: string }` (documented in JSDoc)
  - `summarize(rows: LogRow[], now: number): { total: number, bySource: Record<string, number>, headless: number, longestPositionGapMs: number, lastPositionAgoMs: number | null }`
  - `capRows(count: number, max: number): number` returning how many oldest rows to delete.

- [ ] **Step 1: Write the failing tests** in `examples/proof/tests/summary.test.cjs`

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, capRows } = require('../src/summary.cjs');
const row = (ts, source = 'position', appState = 'background') => ({ ts, source, appState, detail: '' });

test('empty log', () => {
  assert.deepEqual(summarize([], 1000), { total: 0, bySource: {}, headless: 0, longestPositionGapMs: 0, lastPositionAgoMs: null });
});
test('counts by source and headless wakes', () => {
  const s = summarize([row(0), row(10, 'geofence', 'headless'), row(20, 'position', 'headless')], 100);
  assert.equal(s.total, 3);
  assert.deepEqual(s.bySource, { position: 2, geofence: 1 });
  assert.equal(s.headless, 2);
});
test('longest gap uses position rows only and any input order', () => {
  const s = summarize([row(900_000), row(0), row(5, 'activity'), row(60_000)], 1_000_000);
  assert.equal(s.longestPositionGapMs, 840_000);
  assert.equal(s.lastPositionAgoMs, 100_000);
});
test('cap drops only the overflow', () => {
  assert.equal(capRows(5000, 5000), 0);
  assert.equal(capRows(5003, 5000), 3);
});
```

- [ ] **Step 2: Add the workspace and run the tests to see them fail**

Root `package.json`: add `"examples/proof"` to `workspaces` and append ` && bun run --cwd examples/proof test` to the `test` script. `examples/proof/package.json`: name `locoray-proof`, private, `"main": "index.js"`, script `"test": "node --test tests/*.test.cjs"`, dependencies installed with `bunx expo install expo-location expo-task-manager expo-sqlite expo-sharing expo-status-bar` on top of `expo ~59.0.5`.

Run: `bun install && bun run --cwd examples/proof test`
Expected: FAIL, cannot find module `../src/summary.cjs`.

- [ ] **Step 3: Implement `summarize` and `capRows` in `examples/proof/src/summary.cjs`**

- [ ] **Step 4: Run the tests**

Run: `bun run --cwd examples/proof test`
Expected: 4 tests pass.

- [ ] **Step 5: Write `app.json`**

Bundle id and Android package `dev.hasangokce.locoray.proof`. Configure the `expo-location` plugin for background use on both platforms with the foreground service enabled (prop names from the v59 docs: `isAndroidBackgroundLocationEnabled`, `isAndroidForegroundServiceEnabled`, `isIosBackgroundLocationEnabled`), plus the location and motion permission strings. `index.js` imports `./src/tasks` before registering `App`.

- [ ] **Step 6: Commit**

```bash
git add package.json bun.lock examples/proof
git commit -m "feat(proof): app shell and log summary for the Expo device proof"
```

---

### Task 2: Background tasks, log and screen

**Files:**
- Create: `examples/proof/src/log.ts`, `examples/proof/src/tasks.ts`, `examples/proof/src/tracking.ts`, `examples/proof/App.tsx`
- Test: `examples/proof/tests/summary.test.cjs` (unchanged; the Expo-bound code is verified on the simulator in step 5)

**Interfaces:**
- Consumes: `summarize`, `capRows`, `LogRow` from Task 1.
- Produces:
  - `log.ts`: `append(row: Omit<LogRow, 'ts' | 'appState'>): void`, `read(limit: number): LogRow[]`, `clear(): void`. `append` opens the database on first use, stamps `ts` with `Date.now()` and `appState` from React Native's `AppState.currentState` (`null` or `unknown` is stored as `headless`), then deletes `capRows(count, 5000)` oldest rows.
  - `tracking.ts`: `start(): Promise<{ ok: true } | { ok: false, reason: 'foreground-denied' | 'background-not-always' | 'services-off' }>`, `stop(): Promise<void>`, `isStarted(): Promise<boolean>`.

- [ ] **Step 1: Implement `log.ts`** with `expo-sqlite`'s synchronous API so it works in a task with no UI. One table `log(ts INTEGER, source TEXT, appState TEXT, detail TEXT)`.

- [ ] **Step 2: Implement `tasks.ts`** at module top level, per the v59 docs:
  - the position task (`defineLocationTask`): `onPosition` appends `source: 'position'` with `lat,lng ±accuracy`; `onError` appends `source: 'error'`.
  - the geofencing task (`defineGeofencingTask`): appends `source: 'geofence'` with enter or exit.
  - the motion activity task (`TaskManager.defineTask`): appends `source: 'activity'` with the activity type.

- [ ] **Step 3: Implement `tracking.ts`**

`start()` in this order: request foreground permission; request background permission and require the Always scope; check location services; request notification permission (a refusal is logged, not fatal); on Android start Expo's background session with title "Locoray proof"; start position delivery with the low-power profile; read one current position and register a single circular geofence of 150 m around it; start background motion activity updates with the foreground service option on Android. Each outcome is appended with `source: 'ui'`. `stop()` undoes all four and stops the Android session.

- [ ] **Step 4: Implement `App.tsx`**

One screen: Start / Stop button reflecting `isStarted()`, the failure reason when `start()` returns `ok: false`, the `summarize` result as five labelled numbers (gaps shown in minutes), the newest 50 rows as `HH:mm:ss source appState detail`, a Clear button, and an Export button that shares all rows as a text file through `expo-sharing`. Refresh on focus and every 5 s while visible.

- [ ] **Step 5: Verify on simulators**

Run: `bunx expo run:ios` and `bunx expo run:android` from `examples/proof`, with a simulated moving location.
Expected on both: after Start, `position` rows appear with `appState` `active`; after sending the app to the background for 2 minutes and returning, new rows exist with `appState` `background`. Denying background permission shows `background-not-always` and no rows are added. Record what was seen under "Simulator" in `docs/PROOF-RESULTS.md`.

- [ ] **Step 6: Commit**

```bash
git add examples/proof
git commit -m "feat(proof): background tasks, wake log and tracking screen"
```

---

### Task 3: Device checklist and decision

**Files:**
- Create: `docs/PROOF-RESULTS.md`
- Modify: `docs/superpowers/specs/2026-12-21-locoray-v1-design.md` (milestone 0 outcome)

**Interfaces:**
- Consumes: the installed proof app and its Export file.

- [ ] **Step 1: Write `docs/PROOF-RESULTS.md`** with the device header (model, OS version, build type, date) and this table, one row per case, columns Case / Steps / Pass means / Result / Evidence:

| Case | Steps | Pass means |
| --- | --- | --- |
| A1 Android background | Start, lock the phone, walk 30 min | `position` rows across the walk, longest gap under 5 min |
| A2 Android swipe-away | Start, swipe the app from recents, walk 15 min, reopen | rows with `headless` or `background` during the walk |
| A3 Android reboot | Start, reboot, do not open the app, walk 15 min, then open | rows after the reboot time |
| A4 Android stationary | Start, leave the phone on a table 2 h | at least one `position` row every 30 min |
| A5 Android force-stop | Start, force-stop in settings, walk 15 min | no rows (expected; recorded as a documented limit) |
| I1 iOS background | Start, lock the phone, walk 30 min | `position` rows across the walk |
| I2 iOS swipe-away | Start, swipe the app away, travel more than 300 m, reopen | a `geofence` exit row and later `position` rows dated before reopening |
| I3 iOS reboot | Start, reboot, unlock once, travel more than 300 m | rows after the reboot time |
| I4 iOS stationary | Start, leave the phone on a table 2 h | record the gaps; no pass threshold, this sizes the `preventSuspend` need |

Release builds only: `bunx expo run:android --variant release --device` and `bunx expo run:ios --configuration Release --device`. iPhone signing uses the owner's Apple account.

- [ ] **Step 2: Hand the builds to the owner and stop.** The owner runs the cases and attaches the Export file for each.

- [ ] **Step 3: Record the decision in the spec** under "Milestones", item 0, as one of the four exits in diagram 8:
  - A1, A2, A3, I1, I2 pass: continue with the Expo approach unchanged.
  - only A3 fails: add a boot receiver to the native module.
  - I2 fails: add significant-change monitoring to the native module.
  - A2 fails: Android returns to its own engine (approach 2).

- [ ] **Step 4: Commit**

```bash
git add docs/PROOF-RESULTS.md docs/superpowers/specs/2026-12-21-locoray-v1-design.md
git commit -m "docs: device proof results and milestone 0 decision"
```

---

## After this plan

Milestones 1 to 5 get their own plan once the decision in Task 3 is recorded. `examples/proof` is deleted when the v1 example app replaces it.
