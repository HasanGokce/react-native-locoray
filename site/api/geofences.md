# Geofences

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

Circular geofences. Crossing one fires [`onGeofence`](../events/on-geofence), also when the app is closed. The OS allows 20 regions on iOS and 100 on Android for the whole app. Locoray itself uses one region on both platforms (on Android while the device is stationary), so your app can add 19 on iOS and 99 on Android. Adding more throws an `invalid-argument` error and adds none of the new geofences.

Geofences are monitored while tracking is on. You can add them at any time: they are stored, and monitoring begins with [`start()`](./lifecycle#start). They need the background location permission, and on Android also the precise location. On Android an identifier can have at most 89 characters.

## addGeofence

```ts
addGeofence(geofence: {
  identifier: string;
  latitude: number;
  longitude: number;
  radius: number;          // metres
  notifyOnEntry?: boolean; // default true
  notifyOnExit?: boolean;  // default true
}): Promise<void>
```

Adds or replaces the geofence with this identifier.

```ts
await Locoray.addGeofence({ identifier: 'site-12', latitude: 41.01, longitude: 28.97, radius: 200 });
```

## addGeofences

```ts
addGeofences(geofences: Geofence[]): Promise<void>
```

Adds several at once.

## removeGeofence

```ts
removeGeofence(identifier: string): Promise<void>
```

Removes one geofence.

## removeGeofences

```ts
removeGeofences(): Promise<void>
```

Removes all geofences added by your app.

## getGeofences

```ts
getGeofences(): Promise<Geofence[]>
```

Lists the geofences added by your app.
