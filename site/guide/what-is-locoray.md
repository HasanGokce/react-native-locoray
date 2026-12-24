# What is Locoray?

:::warning Version 1 beta
Locoray is available on npm. Behavior on physical devices remains unverified. Names and defaults may change before the stable release.
:::

Locoray is an open-source (MIT) background location library for Expo and React Native. Version 1 is being built as a replacement for Transistorsoft's `react-native-background-geolocation`: the same style of API and events, without a licence key.

It needs **Expo SDK 59 or later**.

## What you get

- Tracking that continues in the background and resumes after the app is closed.
- Moving and stationary detection, so GPS is not kept busy while the device sits still.
- A heartbeat while stationary (every 15 minutes by default).
- Circular geofences.
- A local location queue your app reads and uploads itself.
- Events for location services, permission and battery-saver changes.

## How it is built

Expo SDK 59 provides the operating-system plumbing. Locoray adds the tracking product on top.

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

Read [How it works](./how-it-works) for the full picture.

## What it is not

- It does not upload anything. Locoray never makes a network call of its own.
- It cannot bypass an Android force-stop, or keep tracking seamlessly after an iOS swipe-away. See [When the app is closed](./closed-app).
- It does not run in Expo Go or on the web.

## Status

[Locoray v1 beta](https://www.npmjs.com/package/@hasangokce/react-native-locoray) is available now. See [installation](./installation) for Expo requirements. See the [roadmap](./roadmap).
