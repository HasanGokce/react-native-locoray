# Stored locations

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Every recorded position is written to a local SQLite queue before its event fires. Positions left out by [`distanceFilter`](../reference/config#distancefilter) are not recorded. Your app reads it, uploads it and deletes what was uploaded.

## getLocations

```ts
getLocations(options?: { since?: number; limit?: number }): Promise<Location[]>
```

Reads the queue, newest first. `since` is an epoch timestamp in milliseconds. Reading does not delete.

## getCount

```ts
getCount(): Promise<number>
```

Number of stored locations.

## destroyLocation

```ts
destroyLocation(uuid: string): Promise<void>
```

Deletes one stored location.

## destroyLocations

```ts
destroyLocations(): Promise<void>
```

Deletes all stored locations.
