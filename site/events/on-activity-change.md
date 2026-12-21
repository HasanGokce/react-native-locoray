# onActivityChange

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Fires when: The detected activity type changed. A new confidence for the same type does not fire it.

## Usage

```ts
const subscription = Locoray.onActivityChange(({ type, confidence }) => {
  console.log(type, confidence);
});

// later
subscription.remove();
```

## Payload

| Field | Type | Notes |
| --- | --- | --- |
| `type` | `string` | `still`, `walking`, `on_foot`, `running`, `on_bicycle`, `in_vehicle` or `unknown` |
| `confidence` | `number` | 0 to 100. Expo reports three levels, given as 33, 66 and 100 |

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'activitychange'`.

## Platform notes

Needs the motion permission, which [`start()`](../api/lifecycle#start) asks for. On iOS it is delivered only while the app process is running.
