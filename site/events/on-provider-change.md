# onProviderChange

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Fires when: Location services were switched on or off, or the location permission changed.

## Usage

```ts
const subscription = Locoray.onProviderChange((provider) => {
  if (!provider.enabled) showLocationOffWarning();
});

// later
subscription.remove();
```

## Payload

| Field | Type | Notes |
| --- | --- | --- |
| `enabled` | `boolean` | Location services are on |
| `authorization` | `string` | `always`, `whenInUse`, `denied` or `notDetermined` |
| `precise` | `boolean` | Precise location is allowed |

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'providerchange'`.

## Platform notes

In this build Locoray is not told about the change when it happens, on either platform. It compares the state when the app comes to the foreground, after `requestPermission()`, and each time it is woken, so the event can be late. With the native module, planned for a later version, Android will report the change at once, also when the app is closed.
