# Locoray — React Native & Expo Background Location SDK

Initial MIT-licensed alpha source. Native Kotlin/Swift background location, bounded
SQLite storage and native lifecycle notifications. Source: https://github.com/HasanGokce/react-native-locoray. Package: `@hasangokce/react-native-locoray` — experimental public `alpha` channel. Full physical-device acceptance checks remain outstanding; this is an experimental release.

## Integration target

Expo development builds, or bare React Native apps with Expo Modules installed.
Expo Go is unsupported. Initial development target: Expo 58, React Native 0.88;
the wider peer ranges have **not** been validated as a compatibility matrix.
Android 26+ and iOS 16+. No Transistorsoft SDK or license key is required.

This implementation uses Expo Modules API rather than maintaining a separate
TurboModule Codegen binding. The public and bridge payload types are in
`src/contracts.ts`; native engines own the lifecycle even when React disconnects.

## Installation

```sh
bun add @hasangokce/react-native-locoray@alpha
```

For an Android phone demo and iPhone distribution requirements, see the
[installation guide](https://github.com/HasanGokce/react-native-locoray/blob/main/docs/INSTALL.md).

### Local development

The repository uses Bun 1.3.14 workspaces with a single root `bun.lock`. Run dependency
installation from the repository root. Node.js 22+ is still required by Expo/React Native
tooling and the Node behavior-test runner.

Build this package (`bun install --frozen-lockfile && bun run build`) and add it as a local
file dependency in the host app. Use a development build and rerun native prebuild/build
after changing plugin options. A native phone demo is included in the repository at
`examples/demo`; see the [installation guide](https://github.com/HasanGokce/react-native-locoray/blob/main/docs/INSTALL.md).

```json
{
  "expo": {
    "plugins": [
      ["@hasangokce/react-native-locoray", {
        "locationPermission": "Yolculuğunuzu kaydetmek için konumunuz kullanılır.",
        "backgroundLocationPermission": "Yolculuk takibi uygulama arka plandayken devam eder."
      }]
    ]
  }
}
```

The plugin uses structured manifest/plist mods and preserves existing background modes.
It does not patch Gradle or Podfiles with regex. Bare hosts must apply equivalent native
permissions and the iOS location background mode themselves or use Expo prebuild.

## API

```ts
import { getTracker } from '@hasangokce/react-native-locoray';

const tracker = getTracker();
const subscription = tracker.onLifecycle(event => {
  console.log(event.type, event.status, event.code);
});

await tracker.configure({
  accuracy: 'balanced',
  distanceFilter: 25,
  maxLocations: 1000,
  notifications: {
    // All lifecycle events are enabled by default.
    messages: {
      started: { title: 'Takip başladı', body: 'Yolculuğunuz kaydediliyor.' },
      stopped: { title: 'Takip durdu', body: 'Yolculuk kaydı sonlandırıldı.' },
    },
    foreground: { title: 'Yolculuk kaydı etkin', body: 'Arka planda konumunuz kullanılıyor.' },
  },
});

// Invoke each from its own visible setup step/button, not an unattended background task.
await tracker.requestPermission('notifications');
await tracker.requestPermission('location');
// On iOS, the preceding location request only acknowledges that the OS prompt was issued.
// When the user returns/responds, read getPermissions() before offering the next step.
const permissions = await tracker.getPermissions();
if (permissions.location === 'granted') {
  // Offer a separate explanation/button for the optional Always permission upgrade:
  // await tracker.requestPermission('backgroundLocation');
  await tracker.start(); // Android may initially return starting; observe onLifecycle/getState.
}

const samples = await tracker.getLocations(100);
const history = await tracker.getHistory(100);
await tracker.stop();
subscription.remove();
// await tracker.clearLocations(); // stop does not delete the user's saved route.
```

Permissions are never assumed granted from a resolved request. Notification denial and
location denial are separate. Notification banners cannot appear before notification
permission, and Focus/DND/channel settings may suppress them. Initial setup records
are still retained in history. No coordinates are included in default notices.

## Native notifications and lifecycle

Defaults cover configured, permission-requested, permission-changed, starting, started,
stopped, blocked and error. Android also submits a mandatory persistent foreground-service
notification with a native Stop action. iOS submits local notifications and forwards the
host notification delegate for unrelated messages. If another SDK replaces the iOS
notification delegate after configure, foreground presentation needs explicit integration.

Native runtime can continue while the app is backgrounded/locked or the React bridge
is detached. It cannot guarantee execution after OS termination, force-stop/force-quit
or reboot. No final stopped notification can be guaranteed when the OS kills a process.
Relaunching an interrupted session marks it blocked and requires an explicit start.

Location queues are capped; oldest entries are evicted. Android intervalMs is an OS update
request, iOS does not use it as a timer. No upload, analytics or API server is included.
Android host apps must review backup exclusions for the app-private location database.

## Verification status

- TypeScript strict build and Node contract/queue/plugin tests run locally.
- Android engine/service compile against the Android 36 SDK.
- Swift engine/store/presenter typecheck against the iOS simulator SDK.
- Android standalone release APK and iOS simulator Release host builds have been compiled.
- The Android demo installs/launches on an emulator; the iOS demo installs/launches on a simulator.
- Native Swift configuration regression tests cover JavaScript number transport.
- Physical-device background behavior, battery use and notification delivery remain
  unverified. Builds and emulator smoke checks are not physical-device route QA.

Development commands from the repository root: `bun run test`, `bun run build`,
`bun run pack:check`.
See the [contracts](https://github.com/HasanGokce/react-native-locoray/blob/main/docs/CONTRACT.md),
[device checks](https://github.com/HasanGokce/react-native-locoray/blob/main/docs/DEVICE-TESTS.md)
and [roadmap](https://github.com/HasanGokce/react-native-locoray/blob/main/docs/ROADMAP.md).
