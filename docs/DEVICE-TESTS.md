# Device checklist for v1

Nothing here has been run yet. Tick a box only after you saw it on a physical device,
and record the device, OS version and build type next to it. Simulator and emulator runs
do not count. The milestone 0 cases are in [PROOF-RESULTS.md](./PROOF-RESULTS.md).

Use a development build or a release build. Expo Go does not work.

## Permissions

- [ ] Ask for location, then background location, then notifications, in the order from the [permissions guide](../site/guide/permissions.md). The prompts match the plugin texts.
- [ ] Deny each permission in turn. `getProviderState()` and `onProviderChange` show it, and tracking does not claim to run.
- [ ] Change a permission in system settings while tracking. `onProviderChange` fires.

## Tracking

- [ ] `start()` in the foreground: `onLocation` fires and rows are stored.
- [ ] Lock the screen and walk 30 minutes: positions keep arriving, with `distanceFilter` respected.
- [ ] Stand still: the state changes to stationary, and back to moving when you walk.
- [ ] `stop()` stops new positions. The Android notification disappears.
- [ ] `getLocations`, `getCount`, `destroyLocation` and `destroyLocations` match what is stored.
- [ ] `getOdometer` is within a sensible error of a measured route; `resetOdometer` sets it to 0.

## Closed app

- [ ] Swipe the app away: tracking continues and the background task receives events.
- [ ] Android: reboot, do not open the app. Tracking resumes (`startOnBoot`).
- [ ] iOS: force-quit the app, then move. The app is relaunched (significant-change).
- [ ] Android force-stop: nothing runs. This is an OS limit and is expected.

## Heartbeat and geofences

- [ ] `onHeartbeat` fires near `heartbeatInterval` on Android; on iOS note the real interval.
- [ ] Geofence enter and exit fire in the foreground, in the background and with the app closed.
- [ ] The OS geofence limit is reported, not hidden.

## Android power

- [ ] With battery optimisation on, note how long tracking survives. `isIgnoringBatteryOptimizations()` and `openBatterySettings()` work if the native module provides them.
- [ ] `isPowerSaveMode()` follows the system setting.

## Record

For every case: device, OS version, build type, permission choices, expected result,
actual result and a log. Do not publish a supported-device list from anything but
physical devices.
