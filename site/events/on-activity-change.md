# onActivityChange

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Fires when: The detected activity changed.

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
| `confidence` | `number` | 0 to 100 |

## In the background

When the app is closed and no listener exists, this event goes to the [background task](../api/background-task) with `event.name === 'activitychange'`.

## Platform notes

Needs the motion permission. On iOS it is delivered only while the app process is running.
