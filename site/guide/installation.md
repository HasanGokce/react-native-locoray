# Installation

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

## Requirements

- Expo SDK 59 or later.
- A development build or a production build. Expo Go does not include native modules like this one.
- For bare React Native apps, see [Bare React Native](./bare-react-native).

## Install

Version 1 is not on npm yet. When the beta is published it will be installed from the `beta` tag:

```sh
bunx expo install expo-location expo-task-manager expo-background-task expo-sqlite
bun add @hasangokce/react-native-locoray@beta
```

Then add the config plugin to `app.json` and rebuild the native app:

```json
{
  "expo": {
    "plugins": ["@hasangokce/react-native-locoray"]
  }
}
```

The plugin adds the permissions, background modes and Android foreground-service declarations. Its options will be documented here when the beta ships.

## Define the background task

Events can arrive when your app has no UI. Register the handler at the top level of your entry file, before the app component:

```ts
// index.ts
import Locoray from '@hasangokce/react-native-locoray';

Locoray.defineBackgroundTask(async (event) => {
  console.log(event.name, event.params);
});
```

See [Background task](../api/background-task).

## Start tracking

```ts
await Locoray.ready({ distanceFilter: 50, heartbeatInterval: 900 });
Locoray.onLocation((location) => console.log(location.coords));
await Locoray.start();
```
