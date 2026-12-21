# Locoray — React Native & Expo Background Location SDK

**Locoray by YonoLabs · Background location. Visible control.**

MIT-licensed native background location tracking and lifecycle notifications for
React Native and Expo on iOS and Android. Kotlin/Swift engines own tracking,
bounded SQLite storage and notification delivery without a running React listener.

**Status:** experimental alpha. Android APK and iOS simulator Release
host builds are available from source; physical-device background/battery acceptance
checks remain outstanding. iPhone distribution requires your Apple signing account.

## v1 is in progress

Locoray v1 is being rebuilt on top of Expo SDK 59's new location API as an open-source
replacement for Transistorsoft's `react-native-background-geolocation`: the same style
of API and events, moving/stationary detection, heartbeat, geofences, and tracking that
resumes after the app is closed. **v1 will require Expo SDK 59 or later.** It is a
design today, not a release, and nothing in it has been verified on devices yet.

- [Documentation site](https://hasangokce.github.io/react-native-locoray/): every event, method and config option, with a page each
- [How it works](site/guide/how-it-works.md): components, states and what wakes a closed app, in diagrams
- [Events](site/events/index.md) · [Config](site/reference/config.md) · [Migrating from Transistorsoft](site/guide/migrating-from-transistorsoft.md) · [Roadmap](site/guide/roadmap.md)

The site's sources live in `site/`. Run it locally with `bun run docs:dev`.

Everything below describes the published `0.1.0-alpha` packages.

## Install on your phone

[Download Android demo APK](https://github.com/HasanGokce/react-native-locoray/releases/download/v0.1.0-alpha.0/locoray-demo.apk) · [Installation guide](docs/INSTALL.md)

The standalone demo needs no development server. iPhone installs need Apple signing;
see the [demo source and instructions](examples/demo/README.md).

## Package

The public npm package is **@hasangokce/react-native-locoray**, distributed on the `alpha` channel:

```sh
bun add @hasangokce/react-native-locoray@alpha
```

Requires an Expo development build or bare React Native with Expo Modules. Expo Go
does not include this module. Development target: Expo 58 / React Native 0.88.

- Native lifecycle alerts: configured, permission requests/results, starting, started,
  stopped, blocked and errors.
- Android foreground-service notification with a native Stop action.
- iOS Core Location engine with local notifications and foreground presentation.
- Bounded app-private SQLite location queue and lifecycle history.
- Typed TypeScript API, runtime state validation and an idempotent Expo config plugin.

Read the [package setup and API](packages/open-location/README.md),
[behavior contracts](docs/CONTRACT.md), [device acceptance checks](docs/DEVICE-TESTS.md),
[roadmap](docs/ROADMAP.md) and [test-first workflow](docs/TDD.md).

OS permissions, notification settings and process termination affect delivery.
Locoray does not promise to bypass force-stop/force-quit or upload your location.

## Development

Use Bun **1.3.14** (pinned in packageManager and CI) with Node.js 22+ for the native
Expo/React Native tooling and Node test runner. Install once at the workspace root;
`bun.lock` is the shared reproducible dependency lockfile.

```sh
bun install --frozen-lockfile
bun run test
bun run pack:check
```

Package sources live under `packages/open-location/`; `OpenLocation` remains the
internal native module identifier. The separate upstream reference checkout is ignored
by Git and npm; Locoray does not depend on the Transistorsoft engine.

See [release instructions](docs/RELEASING.md) for npm publishing.
