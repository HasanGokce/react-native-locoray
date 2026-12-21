# Lifecycle

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Configure Locoray once per launch, then start and stop tracking.

## ready

```ts
ready(config: Config): Promise<State>
```

Applies the [config](../reference/config) and restores the previous state. If tracking was on when the app was closed, it is on again after `ready()`. Call it before any other method.

```ts
const state = await Locoray.ready({ distanceFilter: 50 });
if (!state.enabled) await Locoray.start();
```

## setConfig

```ts
setConfig(config: Partial<Config>): Promise<State>
```

Changes config while running. Also used to update the Android notification text.

```ts
await Locoray.setConfig({ notification: { title: 'Tracking', text: 'Last update 14:05' } });
```

## start

```ts
start(): Promise<State>
```

Turns tracking on. The first start must happen while the app is visible, because Android can only start a foreground service from the foreground.

## stop

```ts
stop(): Promise<State>
```

Turns tracking off: no positions, no heartbeat, no restart on boot. Stored locations are kept.

## getState

```ts
getState(): Promise<State>
```

Returns the current config plus `enabled`, `isMoving` and `odometer`.
