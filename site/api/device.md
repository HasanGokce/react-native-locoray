# Device and permissions

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

## getProviderState

```ts
getProviderState(): Promise<{
  enabled: boolean;
  authorization: 'always' | 'whenInUse' | 'denied' | 'notDetermined';
  precise: boolean;
}>
```

Whether location services are on, and which location permission the app has. See [`onProviderChange`](../events/on-provider-change) for changes.

## requestPermission

```ts
requestPermission(kind: 'location' | 'backgroundLocation' | 'notifications'): Promise<void>
```

Asks for one permission. Resolving means the request was made, not that it was granted. See [Permissions](../guide/permissions). `backgroundLocation` rejects with code `permission-denied` when `location` was not granted first. On iOS `notifications` does nothing unless [`debug`](../reference/config#debug) is active.

## isPowerSaveMode

```ts
isPowerSaveMode(): Promise<boolean>
```

Whether battery saver or Low Power Mode is on.

:::info Not in this build
Expo cannot read this. Until Locoray's native module is added, the call rejects with code `unsupported` on both platforms.
:::

## isIgnoringBatteryOptimizations

```ts
isIgnoringBatteryOptimizations(): Promise<boolean>
```

Android: whether the app is exempt from battery optimisation. Always `true` on iOS.

:::info Not in this build
On Android the call rejects with code `unsupported` until Locoray's native module is added.
:::

## openBatterySettings

```ts
openBatterySettings(): Promise<void>
```

Android: opens the system list of apps for battery optimisation, where the user picks your app. Does nothing on iOS.
