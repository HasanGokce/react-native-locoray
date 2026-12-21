# onHeartbeat

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Fires when: Every `heartbeatInterval` seconds while the device is stationary. Locoray requests a fresh position for it, unless the last one is less than 10 seconds old. If none arrives, the last known position is used, so check `location.timestamp`.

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

The heartbeat needs a moment when Locoray's JavaScript runs. All of this is unverified on devices.

- **Android:** JavaScript timers stop while the app is in the background, even with the foreground service. The heartbeat is then checked on every activity update and position, and by a background task the system runs at most every 15 minutes. It can be late.
- **iOS:** best effort, and it can be late by hours, unless [`preventSuspend`](../reference/config#preventsuspend) is `true`, which is meant to keep it on time.
- The system runs the background task only with a network connection, on both platforms.

A late heartbeat fires once; missed ones are not repeated.
