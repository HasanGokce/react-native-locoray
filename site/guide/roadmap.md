# Roadmap

## Released

[Locoray v1 beta](https://www.npmjs.com/package/@hasangokce/react-native-locoray) supports Expo SDK 59 and later. [Install the beta](./installation).

### Earlier releases

`0.1.0-alpha`: own Kotlin and Swift engines, start and stop, a bounded location queue and lifecycle notifications. No restart after the app is closed or the device reboots. Targets Expo 55 to 58. It will be deprecated on npm when v1 ships.

## Version 1

| # | Milestone | Status |
| --- | --- | --- |
| 0 | Proof on physical devices that Expo's API keeps tracking after the app is closed and after a reboot | Planned |
| 1 | Core: types, storage, `ready` / `start` / `stop`, `onLocation`, background task | Written, tested with a fake engine only |
| 2 | Moving and stationary detection, heartbeat, odometer, `getCurrentPosition` | Written, tested with a fake engine only |
| 3 | Geofences; native module for provider, permission, power and battery events | Geofences written, tested with a fake engine only. Native module not started |
| 4 | Example app, device test matrix | Not started |
| 5 | Version 1 beta on npm | Published |
| | `1.0.0` on `latest`, only after the device matrix passes on physical devices | Not started |

If milestone 0 shows a gap, the plan changes before milestone 1: a boot receiver or significant-change monitoring is added to the native module, or Android keeps its own engine.

## After version 1

- Optional HTTP uploader as a separate package. Never hidden uploads.
- Scheduler (tracking by time of day).
- Polygon geofences, and more geofences than the OS limit.
