# Locoray v1 design

Date: 2026-12-21. Status: approved by the owner on 2026-12-21.

## Intent

Locoray becomes a usable, open-source replacement for Transistorsoft's
`react-native-background-geolocation` in Expo apps. The first consumer is the owner's
own app, which today depends on the licensed
Transistorsoft SDK. The owner finds that SDK heavier than the need: a position roughly
every 15 minutes is enough, and what matters most is that tracking keeps working when
the app is closed.

Expo SDK 59 now ships most of the OS plumbing (background position delivery that
outlives the process, geofencing, background motion activity, headless JS). Locoray v1
is built on top of that instead of maintaining its own location engines.

## Goals

- Install on Expo SDK 59 and later. SDK 59 is the minimum.
- Cover everything the first consumer app uses from Transistorsoft today, plus geofencing.
- An API close enough to Transistorsoft's that migrating is mostly renaming.
- A documentation site on GitHub with a page for every event, method and config field.
- Honest, tested statements about what happens when the app is closed or the device
  reboots, per platform.

## Non-goals for v1

- HTTP upload and sync of locations (the app reads the queue and uploads itself).
- Scheduler (tracking by time of day).
- Polygon geofences, and paging beyond the OS limits (20 regions on iOS, 100 on Android).
- Remote log upload, licence keys, a demo server.
- Web and Expo Go. Bare React Native apps are supported once they install Expo Modules
  (the `expo` package); they set up permissions by hand because the config plugin only
  runs with prebuild.
- Migrating the first consumer app. That is a separate project after v1 is out.

## Anti-goals

- Promising tracking after an Android force-stop, or anything else the OS forbids.
- Any network call the app did not make itself.
- Documenting behaviour that was not seen on a physical device.

## Constraints

- `expo-location/next` is labelled beta by Expo and may change between SDKs. Locoray
  pins a tested SDK range and hides Expo's types behind its own.
- Background tasks must be defined at the top level of a module loaded at startup
  (an Expo rule). The app calls one Locoray function there.
- On Android, background delivery without a foreground service is throttled to a few
  positions per hour. Steady tracking needs Expo's background session (a foreground
  service with a notification), which can only start while the app is visible.
- On iOS, motion activity updates do not wake a suspended app. Waking relies on
  position delivery and geofence events.
- The package manager is Bun. The repo works test-first (`docs/TDD.md`).

- Found on 2026-12-21 (simulator and Expo's iOS source): on iOS, Expo's position delivery
  has only two useful rates. The default profile delivers about one position per second
  in the background; the low-power profile uses a 3000 m distance filter and is the only
  one that adds significant-change relaunch. `distanceFilter`, the stationary switch and
  the heartbeat are therefore Locoray's job, on top of these two modes. Battery cost of
  the default profile is unmeasured.

## Approaches

1. **Build on Expo's new location API (chosen).** Locoray is mostly TypeScript over
   `expo-location`, `expo-location/next`, `expo-task-manager` and `expo-background-task`,
   with one small native module for what Expo lacks. Least native code to own and test;
   OS changes are absorbed by Expo. Cost: depends on a beta API, and most of the alpha's
   Kotlin and Swift engine is deleted.
2. **Keep growing the alpha's own native engines.** Full control and no dependency on
   Expo's beta API. Cost: boot restart, relaunch, geofencing, activity recognition and
   headless JS all have to be written and device-tested from scratch on two platforms.
3. **Thin wrapper over the old `expo-location` task API only.** Cheapest, but its
   documented Android behaviour does not restart a closed app, which defeats the main
   requirement.

The owner chose approach 1 on 2026-12-21.

## What the app developer sees

```ts
// index.ts, top level: required so events arrive when the app was closed
import Locoray from '@hasangokce/react-native-locoray';
Locoray.defineBackgroundTask(async (event) => { /* event.name, event.params */ });

// when a shift starts
await Locoray.ready({ distanceFilter: 50, stopTimeout: 5, heartbeatInterval: 900,
  stopOnTerminate: false, startOnBoot: true,
  notification: { title: 'Tracking', text: 'Recording your route' } });
Locoray.onLocation((location) => {});
await Locoray.start();
```

### Methods

| Group | Methods |
| --- | --- |
| Lifecycle | `ready(config)`, `setConfig(partial)`, `start()`, `stop()`, `getState()` |
| Position | `getCurrentPosition({ samples, timeout, maximumAge, persist, extras })`, `changePace(isMoving)` |
| Stored locations | `getLocations({ since, limit })`, `getCount()`, `destroyLocations()`, `destroyLocation(uuid)` |
| Odometer | `getOdometer()`, `resetOdometer()` |
| Geofences | `addGeofence(s)`, `removeGeofence(s)`, `getGeofences()` |
| Device | `getProviderState()`, `requestPermission(kind)`, `isPowerSaveMode()`, `isIgnoringBatteryOptimizations()`, `openBatterySettings()` |
| Background | `defineBackgroundTask(handler)` |

### Events

`onLocation`, `onMotionChange`, `onActivityChange`, `onProviderChange`, `onHeartbeat`,
`onGeofence`, `onEnabledChange`, `onPowerSaveChange`. Each returns a subscription with
`remove()`. When no listener is attached because the app was closed, the same event is
delivered to the handler given to `defineBackgroundTask`.

### Location record

`uuid`, `timestamp`, `coords` (latitude, longitude, accuracy, altitude, speed, heading),
`isMoving`, `activity` (type, confidence), `odometer`, `event` (`motionchange`,
`heartbeat`, `geofence`, or none). Fields the OS did not provide are `null`.

### Config defaults

`desiredAccuracy: 'high'`, `distanceFilter: 50` m, `stopTimeout: 5` min,
`heartbeatInterval: 900` s, `stationaryRadius: 150` m, `maxRecords: 1000`,
`maxDaysToPersist: 3`, `stopOnTerminate: false`, `startOnBoot: true`,
`preventSuspend: false`, `logLevel: 'off'`.

Also part of v1 because the first consumer app relies on them: `setConfig({ notification })` updates
the Android notification text while tracking; `getProviderState()` reports whether
location services are on and whether the permission is Always, When-in-use or denied;
`backgroundPermissionRationale` shows the Android dialog before the background
permission request. If Expo's background session cannot update its notification in
place, the native module posts it.

## How it works

- **Tracking.** `start()` registers Expo's background position delivery and, on Android,
  starts Expo's background session so the notification shows and delivery is steady.
- **Moving and stationary.** A small state machine in TypeScript takes positions and
  motion activity as input. After `stopTimeout` minutes of being still it emits
  `onMotionChange(false)`, lowers the position request and registers a geofence of
  `stationaryRadius` around the last position. Leaving that geofence, or a moving
  activity on Android, switches back and emits `onMotionChange(true)`.
- **Heartbeat.** While stationary, a position is requested about every
  `heartbeatInterval` seconds and emitted as `onHeartbeat`. On Android this rides on the
  foreground service. On iOS the default is best effort through the OS background task
  scheduler, which can go hours without firing. With `preventSuspend: true` Locoray keeps
  low-accuracy position updates running while stationary so the app stays awake and the
  heartbeat fires on time, at a battery cost the docs state. The first consumer app will set it.
- **Storage.** Every position is written to a bounded SQLite queue before any event is
  emitted, so nothing is lost when no JavaScript listener exists.
- **Closed app.** Position, geofence and Android activity events start the app's
  JavaScript without UI; Locoray restores its state from storage and runs the handler
  from `defineBackgroundTask`. On Android, provider, permission and power-save changes
  also reach that handler when the app is closed, through receivers in the native
  module. On iOS they are delivered only while the process is alive or on the next wake.
- **iOS after the user swipes the app away.** Position delivery alone does not relaunch
  it. Locoray therefore keeps one geofence around the last position for the whole time
  tracking is on, not only while stationary; leaving it relaunches the app and tracking
  resumes. The promise is "resumes on the next significant movement", not continuity.
- **Native module (small).** Provider and permission change events, power-save change,
  battery-optimisation status and settings screen. Written with Expo Modules 2.0. A boot
  receiver is added here only if the first milestone shows Expo does not resume tracking
  after a reboot by itself.
- **Config plugin.** Adds the permissions, background modes and foreground-service
  declarations, and stays idempotent.

## System in pictures

### 1. Components

Everything above the dashed line is Locoray. Only the Expo layer knows Expo's API; the
rest of Locoray talks to it through one internal interface, so the engine underneath can
be replaced later without changing the public API or the docs.

```mermaid
flowchart TB
  App["Your app"]
  subgraph Locoray["@hasangokce/react-native-locoray"]
    API["Public API<br/>ready, start, stop, on* events"]
    Core["Core (TypeScript)<br/>motion state machine, heartbeat,<br/>odometer, geofence registry"]
    Store[("Location queue<br/>SQLite")]
    Port["Engine interface<br/>(the only seam)"]
    ExpoLayer["Expo layer"]
    Native["Small native module<br/>provider, permission, power,<br/>battery settings"]
    Plugin["Config plugin<br/>permissions, background modes"]
  end
  subgraph Expo["Expo SDK 59+"]
    LocNext["expo-location/next<br/>position task, geofences"]
    Loc["expo-location<br/>motion activity"]
    TM["expo-task-manager<br/>JS without UI"]
    BT["expo-background-task<br/>periodic wake"]
    SQL["expo-sqlite"]
  end
  OS["iOS Core Location / Android location services"]
  App --> API --> Core
  Core --> Store
  Core --> Port
  Port --> ExpoLayer
  Port --> Native
  ExpoLayer --> LocNext & Loc & TM & BT
  Store --> SQL
  LocNext & Loc & Native --> OS
  Plugin -. build time .-> App
```

### 2. Who owns what

```mermaid
flowchart LR
  subgraph Yours["Written in Locoray"]
    A1["API and events"]
    A2["Moving / stationary logic"]
    A3["Heartbeat"]
    A4["Storage and odometer"]
    A5["Provider, power, battery (native)"]
    A6["Docs site"]
  end
  subgraph Theirs["Provided by Expo"]
    B1["Background position delivery"]
    B2["Android foreground service"]
    B3["Geofence monitoring"]
    B4["Motion activity"]
    B5["Starting JS when the app is closed"]
  end
  subgraph Later["Not in v1"]
    C1["HTTP sync"]
    C2["Scheduler"]
    C3["Polygon geofences"]
  end
```

### 3. Tracking states

```mermaid
stateDiagram-v2
  [*] --> Unconfigured
  Unconfigured --> Stopped: ready(config)
  Stopped --> Moving: start()
  Moving --> Stationary: still for stopTimeout
  Stationary --> Moving: left stationary geofence / moving activity / changePace(true)
  Moving --> Blocked: permission or location services lost
  Stationary --> Blocked: permission or location services lost
  Blocked --> Moving: restored
  Moving --> Stopped: stop()
  Stationary --> Stopped: stop()
  Blocked --> Stopped: stop()
```

`onMotionChange` fires on every switch between Moving and Stationary. `onProviderChange`
fires on entering and leaving Blocked. `onEnabledChange` fires on start and stop.

### 4. One position, from the OS to the app

```mermaid
sequenceDiagram
  participant OS
  participant Expo as Expo position task
  participant Core as Locoray core
  participant DB as SQLite queue
  participant App
  OS->>Expo: new position
  Expo->>Core: onPosition
  Core->>Core: update state machine and odometer
  Core->>DB: insert record
  alt app is open
    Core->>App: onLocation(listener)
  else app was closed
    Core->>App: defineBackgroundTask handler
  end
```

The record is stored before anything is emitted, so a crash in app code cannot lose it.

### 5. Going stationary and waking again

```mermaid
sequenceDiagram
  participant OS
  participant Core as Locoray core
  participant App
  Note over Core: no movement for stopTimeout
  Core->>OS: lower position request
  Core->>OS: register geofence (stationaryRadius)
  Core->>App: onMotionChange(false)
  loop every heartbeatInterval
    Core->>OS: request one position
    OS-->>Core: position
    Core->>App: onHeartbeat
  end
  OS->>Core: geofence exit (or moving activity on Android)
  Core->>OS: full position request again
  Core->>App: onMotionChange(true)
```

### 6. What wakes a closed app

```mermaid
flowchart TB
  subgraph Android
    AA["Position delivery"] --> W1["JS starts without UI"]
    AB["Geofence event"] --> W1
    AC["Motion activity change"] --> W1
    AD["Provider / power change<br/>(native receivers)"] --> W1
    AE["Device reboot<br/>(to be proven in milestone 0)"] --> W1
    AF["User force-stop in settings"] --> X1["Nothing until the app is opened"]
  end
  subgraph iOS
    IA["Position delivery<br/>(app in background)"] --> W2["JS runs"]
    IB["Geofence exit<br/>(also after swipe-away)"] --> W2
    IC["Background task scheduler<br/>(best effort)"] --> W2
    ID["Swipe-away, no movement"] --> X2["Nothing until the user moves"]
  end
  W1 --> H["Locoray restores state from SQLite<br/>and calls the background handler"]
  W2 --> H
```

### 7. Heartbeat on each platform

```mermaid
flowchart TB
  S["Stationary, heartbeatInterval reached"] --> P{Platform}
  P -->|Android| A["Foreground service is alive<br/>request one position"] --> E["onHeartbeat"]
  P -->|iOS| Q{preventSuspend}
  Q -->|true| I1["Low-accuracy updates keep the app awake<br/>timer fires on time"] --> E
  Q -->|false| I2["OS scheduler decides<br/>may be late by hours"] --> E
```

### 8. Milestones and the go/no-go

```mermaid
flowchart LR
  M0["0. Proof on devices<br/>(Expo API only)"] --> G{Passes?}
  G -->|yes| M1["1. Core"] --> M2["2. Motion, heartbeat"] --> M3["3. Geofences, native module"] --> M4["4. Example app, docs site"] --> M5["5. 1.0.0-beta.0"] --> D{Device matrix passes?} -->|yes| R["1.0.0"]
  G -->|reboot only fails| F1["Add boot receiver"] --> M1
  G -->|iOS relaunch fails| F2["Add significant-change monitoring"] --> M1
  G -->|Android does not survive close| F3["Own Android engine (approach 2)"]
```

## Milestones

0. **Proof on devices (go/no-go).** A throwaway Expo 59 app using only Expo's API, on
   one physical Android and one iPhone. Must show: tracking continues after swiping the
   app away; resumes after a reboot without opening the app (Android); a geofence exit
   relaunches a closed app (iOS). If Android does not survive being closed even with the
   foreground service, stop and return to approach 2 for Android. If only reboot fails,
   add a boot receiver to the native module. If the iOS geofence relaunch fails, add
   significant-change monitoring to the native module.
   The implementation plan covers this milestone first and stops for the owner's device
   results; milestones 1 to 5 are planned after it passes.
1. Core: types, storage, state machine, `ready/start/stop`, `onLocation`, background task.
2. Motion, heartbeat, odometer, `getCurrentPosition`.
3. Geofences and the native module (provider, power, battery).
4. Example app, device test matrix, documentation site.
5. Release `1.0.0-beta.0` on the `beta` npm tag. `1.0.0` on `latest` follows only after
   the device matrix passes on physical devices. The old alpha versions are deprecated
   on npm with a pointer to v1.

## Documentation site

Published with GitHub Pages from this repo, built in CI on every release. Pages:
getting started, installation and config plugin, manual setup for bare React Native,
permissions, how tracking works
(moving, stationary, closed app, platform limits), one page per event, one page per
method group, config reference, geofencing, migrating from Transistorsoft (name-by-name
table), device test results, roadmap. The API pages are generated from the TypeScript
types so they cannot drift from the code.

GitHub Pages needs the repository to be public (or a paid plan). The repository is
private today; making it public is the owner's step.

## Testing

Unit tests drive the state machine, storage and API through a fake of the Expo layer,
as the alpha already does with its injectable port. The example app is the harness for
`docs/DEVICE-TESTS.md`, which is rewritten for v1. Physical-device runs are done by the
owner; simulators cover what they can.

## Calls made by the author (not decided by the owner)

- Scope is "what the first consumer app uses, plus geofencing"; HTTP sync and scheduler wait.
- Method and event names follow Transistorsoft's.
- Motion detection uses `expo-location`'s motion activity, not raw `expo-sensors`
  accelerometer data; `expo-sensors` is not a dependency in v1.
- SQLite through `expo-sqlite` for storage.
- Only one internal layer may import Expo's location packages (diagram 1).
- `preventSuspend` is opt-in; the default favours battery.
- Closed-app provider and power events on Android only; the iOS limit is documented.
- One geofence stays registered on iOS for the whole tracking session.
- VitePress with generated API pages for the site.
- The package name stays `@hasangokce/react-native-locoray`; v1 is a breaking change
  from the alpha with no compatibility layer.

## Left to the builder

File layout, internal type names, the exact state-machine thresholds beyond the
defaults above, the SQLite schema, and how the Expo layer is faked in tests.
