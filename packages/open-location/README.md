# Locoray

Open-source background location tracking for Expo, built on Expo SDK 59's location API. It gives a Transistorsoft-style API: `ready`, `start`, `stop`, moving and stationary detection, heartbeat, geofences, a stored location queue and an odometer.

Package: `@hasangokce/react-native-locoray`
Documentation: https://hasangokce.github.io/react-native-locoray/

## Status

[Locoray v1 beta](https://www.npmjs.com/package/@hasangokce/react-native-locoray) is available on npm. Nothing has been verified on a physical device. Features that need native code that Expo does not provide (power-save state, battery-optimisation settings, pushed provider-change events) return an "unsupported in this build" result for now.

## Install

Requires Expo SDK 59 or later and a development or production build. Expo Go does not work.

```sh
bunx expo install expo-location expo-task-manager expo-background-task expo-sqlite
bun add @hasangokce/react-native-locoray@beta
```

With npm, install the same Expo modules and run `npm install @hasangokce/react-native-locoray@beta`.

Add the config plugin to `app.json` and rebuild the native app:

```json
{ "expo": { "plugins": ["@hasangokce/react-native-locoray"] } }
```

All plugin options are optional: `locationPermission`, `backgroundLocationPermission`, `motionPermission` (iOS usage texts) and `androidNotificationIcon`. See the [installation guide](https://hasangokce.github.io/react-native-locoray/guide/installation).

## Minimal use

```ts
// index.ts, top level, before the app component
import Locoray from '@hasangokce/react-native-locoray';

Locoray.defineBackgroundTask(async (event) => {
  console.log(event.name, event.params);
});
```

```ts
await Locoray.ready({ distanceFilter: 50, heartbeatInterval: 900 });
Locoray.onLocation((location) => console.log(location.coords));

await Locoray.requestPermission('location');
await Locoray.requestPermission('backgroundLocation');
await Locoray.requestPermission('notifications');

await Locoray.start();
```

## Development

From the repository root: `bun install`, `bun run test`, `bun run pack:check`, `bun run docs:build`. See [AGENTS.md](./AGENTS.md) for the test-first rules.
