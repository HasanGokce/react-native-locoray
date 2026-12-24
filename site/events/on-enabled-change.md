# onEnabledChange

:::warning Version 1 beta
Locoray is available on npm. Behavior on physical devices remains unverified. Names and defaults may change before the stable release.
:::

Fires when: Tracking was turned on or off, by `start()` or `stop()`, or because the app was closed with [`stopOnTerminate`](../reference/config#stoponterminate) set to `true`.

## Usage

```ts
const subscription = Locoray.onEnabledChange((enabled) => {
  console.log(enabled ? 'tracking' : 'stopped');
});

// later
subscription.remove();
```

## Payload

`boolean`: `true` when tracking is on.

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'enabledchange'`.
