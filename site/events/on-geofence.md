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
| `location` | [Location](../reference/location) | Position at the crossing, up to a minute old, or the last known one when no new position arrives; its `event` is `geofence`. It is stored in the queue, but [`onLocation`](./on-location) does not fire for it. If the device has no position, it is the centre of the geofence with the radius as accuracy |

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'geofence'`.

## Platform notes

Geofence events wake a closed app on both platforms. The OS allows 20 regions on iOS and 100 on Android for the whole app. Locoray itself uses one region on both platforms (on Android while stationary), so your app gets 19 and 99.

A geofence added while the device is already inside it reports `ENTER`. The OS repeats its reports after every registration and relaunch; Locoray remembers the last state and does not pass repeats on to your app. Only a real change fires the event. A geofence with `notifyOnEntry` or `notifyOnExit` set to `false` stays silent for that direction.
