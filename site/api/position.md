# Position

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
:::

## getCurrentPosition

```ts
getCurrentPosition(options?: {
  samples?: number;      // 1 to 10, default 1
  timeout?: number;      // seconds, up to 300, default 30
  maximumAge?: number;   // milliseconds, default 0
  persist?: boolean;     // default true while tracking
  extras?: Record<string, unknown>;
}): Promise<Location>
```

Requests one fresh position. With `samples` above 1, the most accurate sample is returned. With `persist`, the result is stored in the queue and emitted through [`onLocation`](../events/on-location).

`timeout` covers all samples together. When it ends, the best sample so far is returned; without any, the call rejects with code `position-unavailable`.

```ts
const location = await Locoray.getCurrentPosition({ samples: 3, timeout: 20, extras: { reason: 'check-in' } });
```

## changePace

```ts
changePace(isMoving: boolean): Promise<void>
```

Forces the moving or stationary state without waiting for detection. Fires [`onMotionChange`](../events/on-motion-change). Rejects with code `not-tracking` while tracking is off or waiting for location to become available.
