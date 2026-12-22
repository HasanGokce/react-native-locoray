# Location record

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

The object delivered by [`onLocation`](../events/on-location) and returned by [`getLocations`](../api/stored-locations#getlocations) and [`getCurrentPosition`](../api/position#getcurrentposition).

| Field | Type | Notes |
| --- | --- | --- |
| `uuid` | `string` | Unique per record |
| `timestamp` | `number` | Epoch milliseconds |
| `coords.latitude` | `number` | Degrees |
| `coords.longitude` | `number` | Degrees |
| `coords.accuracy` | `number \| null` | Metres |
| `coords.altitude` | `number \| null` | Metres |
| `coords.speed` | `number \| null` | Metres per second |
| `coords.heading` | `number \| null` | Degrees from north |
| `isMoving` | `boolean` | Motion state when recorded |
| `activity.type` | `string` | `still`, `walking`, `on_foot`, `running`, `on_bicycle`, `in_vehicle` or `unknown` |
| `activity.confidence` | `number` | 0 to 100 |
| `odometer` | `number` | Metres travelled since the last reset, up to this position |
| `event` | `string \| null` | `motionchange`, `heartbeat`, `geofence`, or `null` for an ordinary position |
| `trigger` | `string`, optional | Only on a `motionchange` to moving that Locoray noticed itself: `position`, `region` or `activity` |
| `extras` | `object \| null` | Whatever was passed to `getCurrentPosition` |

Fields the OS did not provide are `null`.

## Example

```json
{
  "uuid": "2f1c9a6e-6f0b-4c0e-9a51-0d7b1f6f2a10",
  "timestamp": 1797868800000,
  "coords": { "latitude": 41.0082, "longitude": 28.9784, "accuracy": 12, "altitude": 40, "speed": 1.3, "heading": 87 },
  "isMoving": true,
  "activity": { "type": "walking", "confidence": 85 },
  "odometer": 1532,
  "event": null,
  "extras": null
}
```
