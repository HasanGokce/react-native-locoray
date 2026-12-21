# onHeartbeat

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Fires when: Every `heartbeatInterval` seconds while the device is stationary. Locoray requests a fresh position for it.

## Usage

```ts
const subscription = Locoray.onHeartbeat(({ location }) => {
  console.log('still here', location.timestamp);
});

// later
subscription.remove();
```

## Payload

| Field | Type | Notes |
| --- | --- | --- |
| `location` | [Location](../reference/location) | Fresh position; its `event` is `heartbeat` |

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'heartbeat'`.

## Platform notes

On Android the heartbeat runs on the foreground service. On iOS it is best effort and can be late by hours unless [`preventSuspend`](../reference/config#preventsuspend) is `true`.
