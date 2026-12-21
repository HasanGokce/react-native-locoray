# Permissions

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Background tracking needs more than one permission, and each OS asks for them in steps.

| Permission | iOS | Android | Needed for |
| --- | --- | --- | --- |
| Location while using the app | Yes | Yes | Any position |
| Location always / in background | Yes | Yes (Android 10+) | Tracking and waking when the app is closed |
| Motion and fitness / activity recognition | Yes | Yes (Android 10+) | Moving and stationary detection |
| Notifications | Only for [`debug`](../reference/config#debug) | Yes (Android 13+) | Showing the foreground notification, and debug notifications |

## Asking

Ask in this order, each from a visible screen:

```ts
await Locoray.requestPermission('location');
await Locoray.requestPermission('backgroundLocation');
await Locoray.requestPermission('notifications');
```

A resolved promise means the request was made, not that it was granted. The motion permission has no call of its own: [`start()`](../api/lifecycle#start) asks for it.

While [`debug`](../reference/config#debug) is active, `start()` also asks for the notification permission, and `requestPermission('notifications')` asks on iOS too. Otherwise that call does nothing on iOS.

Read the result with [`getProviderState()`](../api/device#getproviderstate) and listen to [`onProviderChange`](../events/on-provider-change), because the user can change it later in system settings.

On Android, set [`backgroundPermissionRationale`](../reference/config#backgroundpermissionrationale) to explain the background permission before the system screen opens.

## If a permission is missing

| Missing | Result |
| --- | --- |
| Background location | Tracking is only reliable while the app is visible; nothing wakes a closed app |
| Precise location | Positions are approximate. On Android, geofences do not work, including the one Locoray uses to notice that the device leaves a stationary position |
| Motion | Stationary detection falls back to position data only |
| Notifications (Android) | Tracking still runs; the notification is not shown in the drawer |
| Notifications, with `debug` | Tracking still runs; no debug notification is shown |
