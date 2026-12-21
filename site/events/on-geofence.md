# onGeofence

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Fires when: The device entered or left a geofence added with `addGeofence`.

## Usage

```ts
const subscription = Locoray.onGeofence(({ identifier, action }) => {
  console.log(identifier, action);
});

// later
subscription.remove();
```

## Payload

| Field | Type | Notes |
| --- | --- | --- |
| `identifier` | `string` | The geofence's identifier |
| `action` | `string` | `ENTER` or `EXIT` |
| `location` | [Location](../reference/location) | Position at the crossing; its `event` is `geofence` |

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'geofence'`.

## Platform notes

Geofence events wake a closed app on both platforms. Limits: 20 geofences on iOS (one is used by Locoray itself), 100 on Android.
