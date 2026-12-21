# Milestone 0: device proof results

Does Expo SDK 59's own location API keep tracking after the app is closed and after a
reboot? This file records what was actually seen. The app under test is
`examples/proof`, which uses only Expo packages.

Nothing is marked as passed unless it was seen on a physical device. Simulator
observations are listed separately and do not count.

## How to run a case

1. Install a release build:
   - Android: `bunx expo run:android --variant release --device` from `examples/proof`
   - iPhone: `bunx expo run:ios --configuration Release --device` (signs with your Apple account)
2. Open the app, press **Clear**, then **Start**. Grant location "Always", motion and
   notifications when asked.
3. Do the steps of the case.
4. Open the app, press **Export**, and save the file next to this document as
   `proof/<case>-<device>.txt`.
5. Fill in the Result and Evidence columns.

The summary on screen shows the number of positions, how many rows were written while
the app had no UI ("Woken without UI"), and the longest gap between positions.

## Devices

| | Model | OS version | Build | Date |
| --- | --- | --- | --- | --- |
| Android | | | release | |
| iPhone | | | release | |

## Cases

| Case | Steps | Pass means | Result | Evidence |
| --- | --- | --- | --- | --- |
| A1 Android background | Start, lock the phone, walk 30 min | `position` rows across the walk, longest gap under 5 min | | |
| A2 Android swipe-away | Start, swipe the app from recents, walk 15 min, reopen | rows with `headless` or `background` during the walk | | |
| A3 Android reboot | Start, reboot, do not open the app, walk 15 min, then open | rows after the reboot time | | |
| A4 Android stationary | Start, leave the phone on a table 2 h | at least one `position` row every 30 min | | |
| A5 Android force-stop | Start, force-stop in settings, walk 15 min | no rows (expected; a documented limit) | | |
| I1 iOS background | Profile default. Start, lock the phone, walk 30 min | `position` rows across the walk | | |
| I2 iOS swipe-away | Profile lowPower. Start, swipe the app away, travel more than 3 km, reopen | a `geofence proof-origin outside` row and later `position` rows dated before reopening | | |
| I3 iOS reboot | Profile lowPower. Start, reboot, unlock once, travel more than 3 km | rows after the reboot time | | |
| I4 iOS stationary | Profile default. Start, leave the phone on a table 2 h | no pass threshold: record the gaps, this sizes the `preventSuspend` need | | |

## What the profiles mean for the design

Expo offers nothing between "every second" (default) and "every 3 km" (low power) on
iOS. Locoray's own layer therefore has to do the work in between: take the per-second
stream, keep one position per `distanceFilter`, and switch delivery down when the device
is stationary. On iOS the relaunch after the app is closed comes with the low-power
profile only, so cases I2 and I3 are run with **low power**, and I1 and I4 with
**default**. The app has a profile button for this; pick it before pressing Start.

## Decision

Fill in after the cases are run. One of:

- A1, A2, A3, I1, I2 pass: continue with the Expo approach unchanged.
- Only A3 fails: add a boot receiver to Locoray's native module.
- I2 fails: add significant-change monitoring to Locoray's native module.
- A2 fails: Android returns to its own engine.

**Decision:** not made yet.

## Simulator observations (do not count as proof)

### iPhone 17 simulator, release build, 2026-12-21

Simulated route at 3 m/s.

- Choosing "Keep Only While Using" at the system prompt: Start is refused with
  `background-not-always` and nothing is started.
- With "Always" granted: Start succeeds, the geofence registers and reports `inside`.
- **Low-power profile: almost no positions, by design.** In about four minutes of
  movement (roughly 700 m) only three `position` rows were written, each when the app
  moved to or from the background. Expo's iOS source explains it
  (`expo-location/ios/next/Profile.swift`, `PositionUpdatesSource.swift`): `lowPower`
  asks Core Location for a 3000 m distance filter at kilometre accuracy, and adds
  significant-change monitoring so the app is relaunched.
- **Default profile: one position per second in the background.** Same route, app in the
  background for 90 s: 101 `position` rows, one per second, no gap. The default profile
  uses `CLLocationUpdate.liveUpdates` with a background activity session, and does not
  start significant-change monitoring.
- Motion activity permission is denied on the simulator, so no `activity` rows.
- `requestNotificationPermissions` does not exist on iOS; the app now asks only on Android.
- Stop ends all three registrations without error.

Not run: Android emulator, app closed, reboot.
