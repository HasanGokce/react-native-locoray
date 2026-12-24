# onPowerSaveChange

:::warning Version 1 beta
Locoray is available on npm. Behavior on physical devices remains unverified. Names and defaults may change before the stable release.
:::

Fires when: Battery saver (Android) or Low Power Mode (iOS) was switched on or off. Both can delay background positions.

:::info Not in this build
Expo does not report this change. You can subscribe, but the event never fires until Locoray's native module is added.
:::

## Usage

```ts
const subscription = Locoray.onPowerSaveChange((isPowerSaveMode) => {
  if (isPowerSaveMode) warnAboutDelayedTracking();
});

// later
subscription.remove();
```

## Payload

`boolean`: `true` when power saving is on.

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'powersavechange'`.

## Platform notes

Planned: on Android this also reaches the background task when the app is closed.
