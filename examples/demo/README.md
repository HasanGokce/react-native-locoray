# Locoray by YonoLabs — phone demo

This is an actual native app using the local `@hasangokce/react-native-locoray` SDK.
Expo Go cannot load it. No location is uploaded by the demo. Starting tracking is
an explicit action; opening the app only prepares configuration and reads state.

## Android install

Official alpha APKs and SHA-256 checksums are attached to the repository's GitHub
release. Download the APK **on your Android phone**, allow installation from the
browser when prompted, and open Locoray by YonoLabs. Requires Android 8 (API 26) or newer,
ARM64 or ARMv7. The APK contains JavaScript; no Metro server/computer is needed.

1. Request notification permission; early events before grant remain in history.
2. Request location permission and respond to the OS prompt.
3. Optionally request background/Always permission in a separate step.
4. Press Start; inspect the native state, local samples and lifecycle history.
5. Background/lock the phone and test your route. Use Stop in the app or the Android
   tracking notification. Clear local samples when finished.

The Android demo disables OS backups. It is a test application, not a safety/navigation
product. Device manufacturers, permission settings and process termination affect tracking.
The official APK uses a dedicated demo signing key, not an application-store upload key.

## Build from source

From the repository root:

```sh
npm --prefix packages/open-location ci --legacy-peer-deps
npm --prefix packages/open-location run build
npm --prefix examples/demo ci
cd examples/demo
npx expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
```

Set JAVA_HOME to JDK 17+ (the installed Android Studio JDK works) and ANDROID_HOME to
your Android SDK. The generated local release uses Expo's test signing key. Never use
that key for a production Play Store app. `scripts/build-demo-android.sh` automates this.

## iPhone

Source is provided, but an Android APK cannot be installed on an iPhone. Install a
locally built iOS app using Xcode and your Apple development team, or use an EAS build
with your own Apple signing credentials and device registration/TestFlight distribution.
No Apple account, certificate or paid signing service is bundled with this project.
`eas.json` includes an internal preview profile; it needs your own Expo/EAS project setup.

## Tests

`npm test` here runs demo control-policy tests. The root `npm test` runs SDK and demo
tests. Native host compilation, simulator checks and physical-device route testing are
separate verification layers; see the repository's device test checklist.

The blank scaffold/assets originated from `expo-template-blank@58.0.30`; its template
license is retained as LICENSE. Locoray source is MIT-licensed at the repository root.
