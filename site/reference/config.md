# Config

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Passed to [`ready()`](../api/lifecycle#ready) and [`setConfig()`](../api/lifecycle#setconfig). An invalid or unknown option makes the call reject with code `invalid-argument`.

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
| [`debug`](#debug) | `boolean \| 'always'` | `false` |

## desiredAccuracy

- Type: `'high' | 'balanced'`
- Default: `'high'`

Position accuracy. `balanced` uses less battery on Android, where positions then arrive at least 100 metres and about one minute apart, whatever `distanceFilter` says. On iOS both values behave the same in this build.

## distanceFilter

- Type: `number`
- Default: `50`
- Range: 0 to 10000 metres

Metres the device must move before the next position is recorded while moving. The distance must also be larger than the accuracy of the new position, otherwise it does not prove movement. `0` records every position.

## stopTimeout

- Type: `number`
- Default: `5`
- Range: 1 to 1440 minutes

Minutes without movement before the state becomes stationary. Locoray checks this whenever its JavaScript runs. When no position or activity update arrives, that can be much later: the system runs Locoray's background task at most every 15 minutes, and only with a network connection.

## stationaryRadius

- Type: `number`
- Default: `150`
- Range: 50 to 5000 metres

Metres. Leaving this circle around the stationary position switches back to moving.

## heartbeatInterval

- Type: `number`
- Default: `900`
- Range: 60 to 86400 seconds

Seconds between heartbeats while stationary.

## preventSuspend

- Type: `boolean`
- Default: `false`

iOS only. Has no effect in this build. Locoray leaves the same position delivery running while stationary whatever this is set to, so that the next movement wakes the app. iOS may pause that delivery, and suspend the app, for a device that lies still; the heartbeat is then late. Expo has no mode that prevents this.

## stopOnTerminate

- Type: `boolean`
- Default: `false`

When `true`, closing the app stops tracking. Until the next time Locoray's JavaScript starts, its state still says that tracking is on; [`onEnabledChange`](../events/on-enabled-change) fires then. Locoray cannot tell why its process ended, so tracking also stops when the system ends the app or the device reboots.

## startOnBoot

- Type: `boolean`
- Default: `true`

Resume tracking after the device reboots.

:::info Not in this build
`false` has no effect yet: Expo registers its background work again after a reboot, and Locoray cannot see that a reboot happened without its native module. Use `stopOnTerminate: true` or call `stop()`.
:::

## maxRecords

- Type: `number`
- Default: `1000`
- Range: whole number, 1 to 100000

Size of the local queue. The oldest records are dropped first.

## maxDaysToPersist

- Type: `number`
- Default: `3`
- Range: 1 to 365 days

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

## debug

- Type: `boolean | 'always'`
- Default: `false`

Shows local notifications about what Locoray does, so you can walk or drive with a test phone and see it work, also with the screen off, the app closed or your own handler broken. They make no sound.

| Value | Development build | Release build |
| --- | --- | --- |
| `false` | Off | Off |
| `true` | On | Off |
| `'always'` | On | On, for TestFlight or internal testing. Do not ship it to your users |

It needs `expo-notifications`, which Locoray does not install for you. Install it and rebuild the native app:

```sh
bunx expo install expo-notifications
```

Without the package, Locoray logs one error and works as usual. See [what the package adds to your app](../guide/installation#debug-notifications).

Every title starts with "Locoray debug:". You see:

- tracking switched on or off, and blocked or resumed when location becomes unavailable or available;
- moving and stationary;
- heartbeats;
- geofences, `ENTER` or `EXIT` with the identifier;
- changes of location services or the location permission;
- errors, whatever `logLevel` says. The same error is shown at most once every ten minutes. Errors in the layer below, such as a damaged database, only go to the device log;
- recorded positions, in one notification that is replaced each time, with the accuracy, the time and a count. The count begins again when the system starts your app anew.

Notifications never contain coordinates. A geofence identifier is shown as you wrote it, also on the lock screen.

[`start()`](../api/lifecycle#start) asks for the notification permission while `debug` is active. When it is refused, tracking works and nothing is shown.

**While your app is visible**, `expo-notifications` asks the handler of your app what to show. Its own default shows everything, and Locoray never sets a handler. If your app calls `setNotificationHandler`, let these through:

```ts
Notifications.setNotificationHandler({
  handleNotification: async ({ request }) => {
    const isLocoray = request.identifier.startsWith('locoray-debug-');
    // Put your own rule for other notifications here; this example hides them.
    return { shouldShowBanner: isLocoray, shouldShowList: isLocoray, shouldPlaySound: false, shouldSetBadge: false };
  },
});
```

Your own notification listeners also receive these notifications; the identifier tells them apart.

If your app shows notifications with another library, be careful on iOS: while `debug` is active, the default handler of `expo-notifications` decides for all notifications that arrive while the app is visible, also those of the other library.

:::info Unverified
None of this has been seen on a physical device: not how iOS and Android show these notifications, and not that they appear when the app is closed.
:::
