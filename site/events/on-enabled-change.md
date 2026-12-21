# onEnabledChange

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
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
