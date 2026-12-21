# onLocation

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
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
