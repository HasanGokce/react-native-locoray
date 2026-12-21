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

- `Info.plist`: location usage descriptions (when-in-use and always), the motion usage description, and `UIBackgroundModes` containing `location`.

## Android

- `AndroidManifest.xml`: fine, coarse and background location, activity recognition, notifications, foreground service and foreground service location permissions, and boot completed.

The exact keys and entries will be listed here when the beta ships.
