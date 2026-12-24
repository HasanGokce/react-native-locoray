# Locoray

Open-source background location tracking for Expo, built on Expo SDK 59's location API. It aims to be a free replacement for Transistorsoft's `react-native-background-geolocation` in Expo apps: the same style of API and events, moving and stationary detection, heartbeat, geofences, and tracking that continues when the app is closed.

Package: `@hasangokce/react-native-locoray` (`packages/open-location`)
Documentation: https://hasangokce.github.io/react-native-locoray/

## Status

[Locoray v1 beta](https://www.npmjs.com/package/@hasangokce/react-native-locoray) is available on npm. Install it with `bun add @hasangokce/react-native-locoray@beta`. **Nothing has been verified on a physical device**. The TypeScript core is tested with a fake engine under Node. Behavior that depends on the OS is marked "unverified" in the code and the docs. Expo SDK 59 or later is required.

The older alpha (`0.1.0-alpha.x`, own Kotlin and Swift engines) is still on npm under the `alpha` tag. Its source is in git history; the last commit before v1 is `e3ad55e`. It will be deprecated when v1 ships.

## Where to read

- [Documentation site](https://hasangokce.github.io/react-native-locoray/): every method, event and config option, one page each. Sources are in `site/`; run `bun run docs:dev`.
- [Package README](packages/open-location/README.md): install and minimal use
- [How it works](site/guide/how-it-works.md) and [Roadmap](site/guide/roadmap.md)
- [Device test results so far](docs/PROOF-RESULTS.md) and the [device checklist](docs/DEVICE-TESTS.md)
- [Test-first workflow](docs/TDD.md) and [releasing](docs/RELEASING.md)
- `examples/proof`: the Expo app used to test Expo's own location API on devices

## Development

Use Bun **1.3.14** (pinned in `packageManager` and CI) and Node.js 22 or later. Install once at the root; `bun.lock` is the only lockfile.

```sh
bun install --frozen-lockfile
bun run test
bun run pack:check
bun run docs:build
```

License: MIT.
