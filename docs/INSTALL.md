# Install Locoray

## Try it on an Android phone

Download `locoray-demo.apk` from the [alpha release](https://github.com/HasanGokce/react-native-locoray/releases/tag/v0.1.0-alpha.0).
The attached SHA256SUMS file lets you verify the binary. This is a standalone demo,
not the npm library. It needs Android 8+ on ARM64/ARMv7. No Expo Go or development
server is required. Android may ask you to allow installation from your browser.

See [phone demo steps](../examples/demo/README.md) for permission setup and local data
management. The app does not start tracking until you press Start. Force-stop and
manufacturer restrictions cannot be bypassed.

## Add the SDK to your React Native / Expo app

The first npm upload is pending maintainer 2FA authorization; the command below works
once the package has been published. Until then, use the repository/local package source.

```sh
npm install @hasangokce/react-native-locoray@alpha
```

Initial integration target: Expo 58, React Native 0.88.1, React 19.3. Use Expo Modules
in bare React Native projects. Expo Go is unsupported: create a native development or
release build. A package installed with npm is not an APK and cannot be tapped to run.

Add to app.json, replacing the permission explanations with text appropriate for your app:

```json
{
  "expo": {
    "plugins": [["@hasangokce/react-native-locoray", {
      "locationPermission": "Your location is used to record trips you start.",
      "backgroundLocationPermission": "Trip recording continues while the app is in the background."
    }]]
  }
}
```

Rebuild the native app after changing plugin settings. Request notification and location
permissions in separate user-visible steps, then inspect getPermissions before start.
Do not treat a resolved request as proof of grant. Opening the app should not silently
start tracking. Keep a visible Stop control and explain data retention.

Read [API usage](../packages/open-location/README.md), [contracts](CONTRACT.md) and
[device acceptance tests](DEVICE-TESTS.md). Default notices contain no coordinates;
your application is responsible for custom notification messages and any data uploads.

## iPhone distribution

No universal sideloadable iPhone package is provided: iOS installs need Apple signing
and an appropriate distribution method (Xcode development, registered-device ad hoc,
or TestFlight/App Store). The repository includes iOS demo source and an EAS preview
profile. Supply your own Apple/Expo account setup; never put signing secrets in Git.
