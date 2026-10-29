# Publishing Locoray

Source repository: https://github.com/HasanGokce/react-native-locoray
Package directory: `packages/open-location`
Current SDK version: `0.1.0-alpha.1`; npm dist-tag: `alpha`; access: public.

The workspace root is private; publish from the package directory only.
A public alpha is downloadable by anyone, but remains experimental. Keep the device
and full native host verification limits explicit in the README and release notes.

1. Run `bun install --frozen-lockfile` and `bun run test` from the repository root.
2. Run `bun run pack:check` from the repository root. Tests inspect the real tarball, consumer entry points,
   native source inclusion and the plugin's runtime dependency.
3. Authenticate in your own terminal using `npm login`; complete browser/2FA verification.
   Never commit an npm token or paste one into chat.
4. Confirm `npm whoami` and `npm view @hasangokce/react-native-locoray versions` (404 is expected
   before the first publication, but is not a reservation or permission guarantee).
5. Run `npm publish --access public --tag alpha` from `packages/open-location`.
   prepublishOnly runs the complete package suite; prepack rebuilds the JavaScript.
6. Verify `npm view @hasangokce/react-native-locoray@alpha version` and a clean consumer install.
7. Tag the exact release commit `v0.1.0-alpha.1`, matching the podspec source tag,
   and push that tag. Update README publication status only after registry verification.

npm versions cannot be reused. If upload succeeds and a later verification fails,
inspect the registry before retrying. Do not move `latest` to an experimental alpha.

For future CI releases, configure npm trusted publishing for this repository and the
specific release workflow. No npm credentials are currently stored in GitHub Actions.

## Standalone Android demo

The demo is a separate application, not the npm package. Run `scripts/build-demo-android.sh`,
then `ANDROID_HOME=... JAVA_HOME=... python3 scripts/sign-demo.py`. The signing helper
creates/reuses `.local-signing/locoray-demo.jks`; its password file and keystore stay local
and are excluded from Git. Back them up privately to sign compatible future demo updates.
Do not upload the key or password with release assets. Losing the key requires users to
uninstall before switching to an unrelated signer.

Upload only `artifacts/locoray-demo.apk` and `artifacts/SHA256SUMS` to the matching GitHub
prerelease. CI's test-key APK is a build check; official download assets are signed with
the dedicated local demo key. Keep test signing separate from production/store signing.
No Play Store publication or Google account is configured.

For iPhone installs, supply an Apple signing identity and distribution method. A simulator
build is not an installable iPhone IPA. EAS profiles are included without paid builds or
account credentials. No signed iPhone release should be claimed until actually produced.
