# Bare React Native

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Locoray is an Expo module, but your app does not have to be an Expo app. A bare React Native app can use it, in development and in production, once Expo Modules are installed:

```sh
bunx install-expo-modules@latest
```

The difference from an Expo app is the config plugin: it only runs with `expo prebuild`. Without prebuild you add the native configuration by hand.

## iOS

These are the `Info.plist` entries the plugin writes, as checked by the plugin tests. Text values are the `expo-location` defaults unless you set the plugin options.

- `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`, `NSLocationAlwaysUsageDescription`: location usage texts (the "always" text from `backgroundLocationPermission` goes into both always keys).
- `NSMotionUsageDescription`: motion usage text.
- `NSLocationTemporaryUsageDescriptionDictionary` with the key `ExpoLocationFullAccuracy`: text for asking for precise location.
- `UIBackgroundModes`: `location`, `fetch` and `processing`.
- `BGTaskSchedulerPermittedIdentifiers`: `com.expo.modules.backgroundtask.processing`.
- `ExpoLocation_motionActivityEnabled`: `true`.

## Android

These are the `AndroidManifest.xml` permissions the plugin writes:

- `android.permission.ACCESS_COARSE_LOCATION`
- `android.permission.ACCESS_FINE_LOCATION`
- `android.permission.ACCESS_BACKGROUND_LOCATION`
- `android.permission.FOREGROUND_SERVICE`
- `android.permission.FOREGROUND_SERVICE_LOCATION`
- `android.permission.POST_NOTIFICATIONS`
- `android.permission.ACTIVITY_RECOGNITION`
- `com.google.android.gms.permission.ACTIVITY_RECOGNITION`
- `android.permission.RECEIVE_BOOT_COMPLETED`

With `androidNotificationIcon`, it also adds a `meta-data` entry `expo.modules.location.foreground_service_icon` that points to the drawable `location_foreground_service_icon`, and writes that drawable in five sizes.

Whether these entries are enough on a real device is unverified.
