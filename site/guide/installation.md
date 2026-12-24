# Installation

:::warning Version 1 beta
Locoray is available on npm. Behavior on physical devices remains unverified. Names and defaults may change before the stable release.
:::

## Requirements

- Expo SDK 59 or later.
- A development build or a production build. Expo Go does not include native modules like this one.
- For bare React Native apps, see [Bare React Native](./bare-react-native).

## Install

Install the [Locoray v1 beta](https://www.npmjs.com/package/@hasangokce/react-native-locoray) and its required Expo modules. The `@beta` tag selects the beta channel.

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

The plugin adds the permissions, background modes and Android foreground-service declarations. It runs the plugins of `expo-location`, `expo-task-manager` and `expo-background-task` for you, so you do not list them yourself. [Bare React Native](./bare-react-native) lists what it writes.

### Plugin options

Every option is optional. Pass them as `["@hasangokce/react-native-locoray", { ... }]`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `locationPermission` | string | The text of `expo-location` | iOS text for the "while using the app" location prompt (`NSLocationWhenInUseUsageDescription`). |
| `backgroundLocationPermission` | string | The text of `expo-location` | iOS text for the "always" location prompt (`NSLocationAlwaysAndWhenInUseUsageDescription` and `NSLocationAlwaysUsageDescription`). |
| `motionPermission` | string | The text of `expo-location` | iOS text for the motion and fitness prompt (`NSMotionUsageDescription`). |
| `androidNotificationIcon` | string | none | Path to the icon of the Android foreground-service notification: a 96x96 white PNG with transparency. |

The texts are given to `expo-location` as they are, so write them in the language of your users. A blank or non-string value is an error that names the option, and so is an option the plugin does not know.

`expo-sqlite` needs no plugin for Locoray.

### If you also list `expo-location`

Expo runs each of these plugins only once per app. The first one to run wins, and a second call with other options is skipped.

- If `expo-location` comes first in `plugins`, your `expo-location` options win and Locoray's text options are ignored.
- If Locoray comes first, Locoray's options win and your `expo-location` options are ignored.

Either way Locoray still adds the iOS `location` background mode and the Android location, foreground-service, notification and activity-recognition permissions it needs. Best is to list only Locoray.

The alpha forced Android `minSdkVersion` to 26. Version 1 does not change it.

### Debug notifications

Only for the [`debug`](../reference/config#debug) option, which shows what Locoray does in local notifications:

```sh
bunx expo install expo-notifications
```

The package changes your native app, in release builds too, so leave it out if you do not use it. Read in its source for SDK 59, not checked in a built app:

- iOS: `expo prebuild` adds the push notification entitlement (`aps-environment`), and your provisioning profile must then allow push. Local notifications do not need it. To leave it out, list `["expo-notifications", { "enableRemoteNotifications": false }]` in `plugins`.
- Android: it adds Firebase Messaging, a service, a broadcast receiver, an activity and the permissions `POST_NOTIFICATIONS` and `RECEIVE_BOOT_COMPLETED`. Locoray's plugin already adds both permissions.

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

Call `ready()` first, add your listeners, then ask for permissions, each from a visible screen and in the order of the [permissions guide](./permissions). `ready()` comes first because [`backgroundPermissionRationale`](../reference/config#backgroundpermissionrationale) is read from its config.

```ts
await Locoray.ready({ distanceFilter: 50, heartbeatInterval: 900 });
Locoray.onLocation((location) => console.log(location.coords));

await Locoray.requestPermission('location');
await Locoray.requestPermission('backgroundLocation');
await Locoray.requestPermission('notifications');

await Locoray.start();
```
