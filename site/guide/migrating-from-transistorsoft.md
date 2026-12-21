# Migrating from Transistorsoft

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Most names are the same on purpose. These are the differences.

| Transistorsoft | Locoray v1 |
| --- | --- |
| `BackgroundGeolocation.ready(config)` | [`Locoray.ready(config)`](../api/lifecycle#ready), with a flat [config](../reference/config) |
| `registerHeadlessTask(fn)` (Android only) | [`defineBackgroundTask(fn)`](../api/background-task) on both platforms, at the top level of the entry file |
| `getLocations()` | [`getLocations({ since, limit })`](../api/stored-locations#getlocations) |
| `location.is_moving` | `location.isMoving` |
| `debug: true` (notifications and sounds) | [`debug: true`](../reference/config#debug), notifications without sounds. Needs `expo-notifications`, and shows nothing in a release build unless it is `'always'` |
| `onHttp`, `sync()`, `url`, `autoSync` | Not in v1. Read the queue and upload from your app |
| `onSchedule`, `schedule` | Not in v1 |
| `onAuthorization`, `onConnectivityChange`, `onNotificationAction`, `onLocationFilter` | Not in v1 |
| Polygon geofences, `geofenceProximityRadius` | Not in v1. Circular geofences up to the OS limit |
| Licence key | None. Locoray is MIT-licensed |

## Uploading locations yourself

```ts
let running: Promise<void> | null = null;

async function uploadBatch() {
  const batch = await Locoray.getLocations({ limit: 100 });
  const ok = await upload(batch); // with a time limit
  if (ok) await Promise.all(batch.map((l) => Locoray.destroyLocation(l.uuid)));
}

// One upload at a time, so no location is sent twice.
function uploadPending() {
  running ??= uploadBatch().finally(() => { running = null; });
  return running;
}

Locoray.onLocation(() => uploadPending());
```

Call the same function in [`defineBackgroundTask`](../api/background-task) so uploads continue when the app is closed. If the app is ended between the upload and the deletion, the same locations are sent again, so let your server ignore a `uuid` it already has.
