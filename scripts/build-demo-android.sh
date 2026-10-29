#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
npm --prefix packages/open-location ci --legacy-peer-deps
npm --prefix packages/open-location run build
npm --prefix examples/demo ci
(cd examples/demo && CI=1 EXPO_NO_TELEMETRY=1 npx expo prebuild --platform android --no-install)
(cd examples/demo/android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a --console=plain)
mkdir -p artifacts
cp examples/demo/android/app/build/outputs/apk/release/app-release.apk artifacts/locoray-demo-test-key.apk
printf '%s\n' 'Built artifacts/locoray-demo-test-key.apk. This uses the template test key.'
printf '%s\n' 'Official download artifacts are re-signed with the private demo key; see docs/RELEASING.md.'
