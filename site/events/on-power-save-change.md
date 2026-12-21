# onPowerSaveChange

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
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
