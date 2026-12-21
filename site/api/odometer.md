# Odometer

:::warning Design preview
Locoray v1 is not released yet and nothing on this page has been verified on physical devices. Names and defaults can change before `1.0.0-beta.0`.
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
