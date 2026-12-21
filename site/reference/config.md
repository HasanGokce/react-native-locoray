# Config

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Passed to [`ready()`](../api/lifecycle#ready) and [`setConfig()`](../api/lifecycle#setconfig).

| Option | Type | Default |
| --- | --- | --- |
| [`desiredAccuracy`](#desiredaccuracy) | `'high' \| 'balanced'` | `'high'` |
| [`distanceFilter`](#distancefilter) | `number` | `50` |
| [`stopTimeout`](#stoptimeout) | `number` | `5` |
| [`stationaryRadius`](#stationaryradius) | `number` | `150` |
| [`heartbeatInterval`](#heartbeatinterval) | `number` | `900` |
| [`preventSuspend`](#preventsuspend) | `boolean` | `false` |
| [`stopOnTerminate`](#stoponterminate) | `boolean` | `false` |
| [`startOnBoot`](#startonboot) | `boolean` | `true` |
| [`maxRecords`](#maxrecords) | `number` | `1000` |
| [`maxDaysToPersist`](#maxdaystopersist) | `number` | `3` |
| [`notification`](#notification) | `{ title: string; text: string }` | none |
| [`backgroundPermissionRationale`](#backgroundpermissionrationale) | `{ title: string; message: string; positiveAction: string; negativeAction: string }` | none |
| [`logLevel`](#loglevel) | `'off' \| 'error' \| 'info' \| 'verbose'` | `'off'` |

## desiredAccuracy

- Type: `'high' | 'balanced'`
- Default: `'high'`

Position accuracy. `balanced` uses less battery.

## distanceFilter

- Type: `number`
- Default: `50`

Metres the device must move before the next position is recorded while moving.

## stopTimeout

- Type: `number`
- Default: `5`

Minutes without movement before the state becomes stationary.

## stationaryRadius

- Type: `number`
- Default: `150`

Metres. Leaving this circle around the stationary position switches back to moving.

## heartbeatInterval

- Type: `number`
- Default: `900`

Seconds between heartbeats while stationary.

## preventSuspend

- Type: `boolean`
- Default: `false`

iOS only. Keeps the app awake while stationary so the heartbeat fires on time. Uses more battery.

## stopOnTerminate

- Type: `boolean`
- Default: `false`

When `true`, closing the app stops tracking.

## startOnBoot

- Type: `boolean`
- Default: `true`

Resume tracking after the device reboots.

## maxRecords

- Type: `number`
- Default: `1000`

Size of the local queue. The oldest records are dropped first.

## maxDaysToPersist

- Type: `number`
- Default: `3`

Records older than this many days are dropped.

## notification

- Type: `{ title: string; text: string }`
- Default: none

Android foreground-service notification. Update it while tracking with `setConfig`.

## backgroundPermissionRationale

- Type: `{ title: string; message: string; positiveAction: string; negativeAction: string }`
- Default: none

Android dialog shown before the background location request.

## logLevel

- Type: `'off' | 'error' | 'info' | 'verbose'`
- Default: `'off'`

How much Locoray writes to the device log.
