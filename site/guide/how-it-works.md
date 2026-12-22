# How it works

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

## Components

Everything in the upper box is Locoray. Only one internal layer talks to Expo, so the engine underneath can be replaced later without changing the public API.

```mermaid
flowchart TB
  App["Your app"]
  subgraph Locoray["@hasangokce/react-native-locoray"]
    API["Public API<br/>ready, start, stop, on* events"]
    Core["Core (TypeScript)<br/>motion state machine, heartbeat,<br/>odometer, geofence registry"]
    Store[("Location queue<br/>SQLite")]
    Port["Engine interface<br/>(the only seam)"]
    ExpoLayer["Expo layer"]
    Native["Small native module (planned)<br/>provider, permission, power,<br/>battery settings"]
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

## Tracking states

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

- [`onMotionChange`](../events/on-motion-change) fires on every switch between Moving and Stationary.
- [`onProviderChange`](../events/on-provider-change) fires on entering and leaving Blocked.
- [`onEnabledChange`](../events/on-enabled-change) fires on start and stop.

## One position, from the OS to your app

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

## Going stationary and waking again

```mermaid
sequenceDiagram
  participant OS
  participant Core as Locoray core
  participant App
  Note over Core: no movement for stopTimeout
  Core->>OS: register geofence (stationaryRadius)
  Core->>OS: lower position request (Android)
  Core->>App: onMotionChange(false)
  loop every heartbeatInterval
    Core->>OS: request one position
    OS-->>Core: position
    Core->>App: onHeartbeat
  end
  OS->>Core: geofence exit, position outside the circle<br/>or moving activity (Android)
  Core->>OS: full position request again (Android)
  Core->>App: onMotionChange(true)
```

## Heartbeat

```mermaid
flowchart TB
  S["Stationary, heartbeatInterval reached"] --> P{Platform}
  P -->|Android| A["Next activity update, position<br/>or background task (about 15 min)"] --> E["onHeartbeat"]
  P -->|iOS| I["Next position, or background task;<br/>late if iOS suspends the app"] --> E
```

### What wakes a stationary iPhone

| Signal | How |
| --- | --- |
| Position delivery | The same one as while moving. iOS is documented to pause it for a still device and to wake the app when it moves |
| Region around the stop | Leaving it. Other libraries report about 200 m on iOS, whatever `stationaryRadius` says |

Neither is proven on devices yet. Expo's low-power mode waits for 3000 m, so Locoray does not use it on iOS. The record that reports the change says in `trigger` what noticed it: `position`, `region` or, on Android, `activity`.

iOS can show its blue location indicator for as long as tracking is on, also while stationary. Expo's API has no option to hide it.
