# onLocation

:::warning Version 1 beta
Locoray is available on npm. Behavior on physical devices remains unverified. Names and defaults may change before the stable release.
:::

Fires when: A position was recorded: while moving (every `distanceFilter` metres), on a motion change, on a heartbeat, or from `getCurrentPosition` with `persist: true`.

## Usage

```ts
const subscription = Locoray.onLocation((location) => {
  console.log(location.coords.latitude, location.coords.longitude);
});

// later
subscription.remove();
```

## Payload

[Location record](../reference/location)

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'location'`.

## Platform notes

The record is already in the local queue when this fires.

On Android the system can deliver positions in batches, minutes late. A position from such a batch can arrive after a newer one, so sort by `timestamp` when the order matters.
