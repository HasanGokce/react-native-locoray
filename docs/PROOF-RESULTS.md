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
| I1 iOS background | Start, lock the phone, walk 30 min | `position` rows across the walk | | |
| I2 iOS swipe-away | Start, swipe the app away, travel more than 300 m, reopen | a `geofence proof-origin outside` row and later `position` rows dated before reopening | | |
| I3 iOS reboot | Start, reboot, unlock once, travel more than 300 m | rows after the reboot time | | |
| I4 iOS stationary | Start, leave the phone on a table 2 h | no pass threshold: record the gaps, this sizes the `preventSuspend` need | | |

## Decision

Fill in after the cases are run. One of:

- A1, A2, A3, I1, I2 pass: continue with the Expo approach unchanged.
- Only A3 fails: add a boot receiver to Locoray's native module.
- I2 fails: add significant-change monitoring to Locoray's native module.
- A2 fails: Android returns to its own engine.

**Decision:** not made yet.

## Simulator observations (do not count as proof)

### iPhone 17 simulator, release build, 2026-12-21

Simulated route at 3 m/s, low-power profile.

- Choosing "Keep Only While Using" at the system prompt: Start is refused with
  `background-not-always` and nothing is started.
- With "Always" granted: Start succeeds, the geofence registers and reports `inside`.
- **Positions did not arrive steadily while the app was in the background.** In about
  four minutes of movement only three `position` rows were written, each within seconds
  of the app being sent to or brought back from the background (20:13:21, 20:15:10,
  20:16:59). The geofence `outside` row was also written at the moment the app returned
  to the foreground. Whether this is the simulator, the low-power profile, or how iOS
  delivers to a backgrounded app is unknown. **Case I1 on a real iPhone answers it; if
  I1 shows the same gaps, repeat I1 with the default profile before deciding.**
- Motion activity permission is denied on the simulator, so no `activity` rows.
- `requestNotificationPermissions` does not exist on iOS; the app now asks only on Android.
- Stop ends all three registrations without error.

Not run: Android emulator, app closed, reboot.
