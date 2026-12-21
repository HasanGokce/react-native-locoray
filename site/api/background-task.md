# Background task

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

When the app is closed, your React components and their listeners do not exist. Locoray starts your JavaScript without UI and calls one handler with the events.

Locoray decides for each event: if at least one listener for that event exists, the listeners get it. If none exists, this handler gets it. An event is never given to both.

## defineBackgroundTask

```ts
defineBackgroundTask(handler: (event: { name: string; params: unknown }) => Promise<void>): void
```

Call it at the top level of your entry file, before the app component is registered. It must not be inside a component, a hook or an `async` function, or it will not be registered when the OS starts the app in the background.

```ts
// index.ts
import Locoray from '@hasangokce/react-native-locoray';

Locoray.defineBackgroundTask(async (event) => {
  switch (event.name) {
    case 'location':
      await uploadPending();
      break;
    case 'providerchange':
      await reportProvider(event.params);
      break;
  }
});
```

## Event names

| `event.name` | `event.params` | Listener equivalent |
| --- | --- | --- |
| `location` | Location | [`onLocation`](../events/on-location) |
| `motionchange` | `{ isMoving, location }` | [`onMotionChange`](../events/on-motion-change) |
| `activitychange` | `{ type, confidence }` | [`onActivityChange`](../events/on-activity-change) |
| `providerchange` | Provider state | [`onProviderChange`](../events/on-provider-change) |
| `heartbeat` | `{ location }` | [`onHeartbeat`](../events/on-heartbeat) |
| `geofence` | `{ identifier, action, location }` | [`onGeofence`](../events/on-geofence) |
| `enabledchange` | `boolean` | [`onEnabledChange`](../events/on-enabled-change) |
| `powersavechange` | `boolean` | [`onPowerSaveChange`](../events/on-power-save-change) |

## Rules

- The handler is called for one event at a time, in order.
- Finish quickly. The OS gives background work a short time, about 30 seconds or less.
- Put a time limit on network requests. Later events wait until the promise of the current one settles, so a request that never ends blocks them all.
- Do not rely on in-memory state. Each wake can be a fresh JavaScript start.
- Which events can wake a closed app differs by platform. See [When the app is closed](../guide/closed-app).
