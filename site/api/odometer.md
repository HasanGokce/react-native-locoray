# Odometer

:::warning Version 1 beta
Locoray is available on npm. Behavior on physical devices remains unverified. Names and defaults may change before the stable release.
:::

Distance travelled while tracking, in metres. It survives app restarts.

## getOdometer

```ts
getOdometer(): Promise<number>
```

Current distance in metres.

## resetOdometer

```ts
resetOdometer(): Promise<void>
```

Sets the distance back to zero.
