# onMotionChange

:::warning Version 1 beta
Locoray is available on npm. Behavior on physical devices remains unverified. Names and defaults may change before the stable release.
:::

Fires when: The device switched between moving and stationary. It becomes stationary after [`stopTimeout`](../reference/config#stoptimeout) minutes without movement, or later when nothing wakes the app, and moving again when it leaves the `stationaryRadius` circle, when a moving activity is detected (Android), or when you call `changePace`. It also fires when tracking continues after location services or the permission were missing while the device was stationary.

## Usage

```ts
const subscription = Locoray.onMotionChange(({ isMoving, location }) => {
  console.log(isMoving ? 'moving' : 'stationary');
});

// later
subscription.remove();
```

## Payload

| Field | Type | Notes |
| --- | --- | --- |
| `isMoving` | `boolean` | The new state |
| `location` | [Location](../reference/location) | Position at the change; its `event` is `motionchange`. If no position is known yet, the event waits for the first one |

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'motionchange'`.

## Platform notes

On iOS a suspended app is not woken by motion activity; the switch back to moving comes from the geofence exit.
