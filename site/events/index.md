# Events

:::warning Version 1 beta
Locoray is available on npm. Behavior on physical devices remains unverified. Names and defaults may change before the stable release.
:::

Every `on*` method takes a callback and returns a subscription with `remove()`.

| Event | Fires when |
| --- | --- |
| [`onLocation`](./on-location) | A position was recorded |
| [`onMotionChange`](./on-motion-change) | The device switched between moving and stationary |
| [`onActivityChange`](./on-activity-change) | The detected activity changed |
| [`onProviderChange`](./on-provider-change) | Location services were switched on or off, or the location permission changed |
| [`onHeartbeat`](./on-heartbeat) | Every `heartbeatInterval` seconds while the device is stationary |
| [`onGeofence`](./on-geofence) | The device entered or left a geofence added with `addGeofence` |
| [`onEnabledChange`](./on-enabled-change) | Tracking was turned on or off |
| [`onPowerSaveChange`](./on-power-save-change) | Battery saver (Android) or Low Power Mode (iOS) was switched on or off |

## Listening when the app is closed

Listeners live in your React code, so they do not exist when the app was closed. An event without a listener goes to the handler registered with [`defineBackgroundTask`](../api/background-task). An event that has a listener does not go to the handler.

A listener may be `async`. Locoray keeps the background time open until its promise settles.
