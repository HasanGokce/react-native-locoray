# Roadmap

Locoray v1 is a rewrite on top of Expo SDK 59's location API, aimed at replacing
Transistorsoft's `react-native-background-geolocation` in Expo apps. See
[How it works](../site/guide/how-it-works.md) and the [events](../site/events/index.md).

## Released

- `0.1.0-alpha`: own Kotlin and Swift engines, start/stop, a bounded location queue and
  lifecycle notifications. No restart after the app is closed or the device reboots.
  Targets Expo 55 to 58. It will be deprecated on npm when v1 ships.

## v1

```mermaid
flowchart LR
  M0["0. Proof on devices"] --> M1["1. Core"] --> M2["2. Motion, heartbeat"] --> M3["3. Geofences, native module"] --> M4["4. Example app, docs site"] --> M5["5. 1.0.0-beta.0"] --> R["1.0.0"]
```

| # | Milestone | Status |
| --- | --- | --- |
| 0 | Proof on physical devices that Expo's API keeps tracking after the app is closed and after a reboot | Planned |
| 1 | Core: types, storage, `ready` / `start` / `stop`, `onLocation`, background task | Not started |
| 2 | Moving and stationary detection, heartbeat, odometer, `getCurrentPosition` | Not started |
| 3 | Geofences; native module for provider, permission, power and battery events | Not started |
| 4 | Example app, device test matrix, documentation site | Not started |
| 5 | `1.0.0-beta.0` on the `beta` npm tag | Not started |
| | `1.0.0` on `latest`, only after the device matrix passes on physical devices | Not started |

If milestone 0 shows a gap, the plan changes before milestone 1: a boot receiver or
significant-change monitoring is added to the native module, or Android keeps its own
engine.

## After v1

- Optional HTTP uploader as a separate package; never hidden uploads.
- Scheduler (tracking by time of day).
- Polygon geofences and more geofences than the OS limit.
