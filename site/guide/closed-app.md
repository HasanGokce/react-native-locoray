# When the app is closed

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

"Closed" means different things, and the operating systems treat them differently.

```mermaid
flowchart TB
  subgraph Android
    AA["Position delivery"] --> W1["JS starts without UI"]
    AB["Geofence event"] --> W1
    AC["Motion activity change"] --> W1
    AD["Provider / power change<br/>(native receivers, planned)"] --> W1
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

## Android

| Situation | What happens |
| --- | --- |
| App in background, screen locked | Tracking continues through the foreground service |
| App swiped from recents | Tracking continues; events go to the [background task](../api/background-task) |
| Device rebooted | Tracking resumes (to be proven on devices). [`startOnBoot: false`](../reference/config#startonboot) has no effect in this build |
| Force stop in system settings | Nothing runs until the user opens the app |

Some manufacturers add their own battery restrictions. Use [`isIgnoringBatteryOptimizations()`](../api/device#isignoringbatteryoptimizations) and [`openBatterySettings()`](../api/device#openbatterysettings) to guide the user.

## iOS

| Situation | What happens |
| --- | --- |
| App in background, screen locked | Tracking continues |
| App swiped away | Tracking pauses, then resumes when the device leaves the geofence Locoray keeps around the last position |
| Device rebooted | Resumes after the first unlock, on the next significant movement |

iOS does not wake an app for motion activity, and it schedules background tasks when it chooses. That is why the [heartbeat](../events/on-heartbeat) is best effort on iOS unless `preventSuspend` is on, which is not proven on devices yet.
