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

After `ready()` has been called once on a device, its config is stored. A [background task](./background-task) that runs in a fresh JavaScript start can therefore use every method without calling `ready()` again.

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

- Without a location permission it rejects with code `permission-denied` and nothing starts. Ask with [`requestPermission`](./device#requestpermission) first.
- It asks for the motion permission itself, once the location permission is there. Tracking also works when the user refuses it.
- While [`debug`](../reference/config#debug) is active it then asks for the notification permission, also when tracking is already on. Refusing it changes nothing else.
- A `stop()` called while a question is open wins: `start()` then resolves with `enabled: false`.
- With location services switched off, tracking is on but waits. It continues when they are switched on again.

## stop

```ts
stop(): Promise<State>
```

Turns tracking off: no positions, no heartbeat, no restart on boot. Stored locations, the odometer and your geofence definitions are kept. Geofences are not monitored until the next `start()`.

`stop()` rejects when the stored state could not be read or saved. Locoray stops position delivery even then, but call it again, because a later start of the app may still find tracking switched on.

## getState

```ts
getState(): Promise<State>
```

Returns the current config plus `enabled`, `isMoving` and `odometer`.

## Errors

A rejected call gives a `LocorayError` with a `code`:

| `code` | Meaning |
| --- | --- |
| `invalid-argument` | A config value, option or argument is not allowed |
| `not-ready` | `ready()` was never called on this device |
| `not-tracking` | The call needs tracking to be on, with location available |
| `permission-denied` | The location permission is missing |
| `position-unavailable` | No position arrived in time, or location services are off |
| `unsupported` | This build cannot do it. See [Device and permissions](./device) |

An error that comes from the operating system or from Expo is passed on as it is.
