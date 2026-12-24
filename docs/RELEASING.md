# Publishing Locoray

Source: https://github.com/HasanGokce/react-native-locoray
Package directory: `packages/open-location`. The workspace root is private; publish from the package directory only.

The alpha (`0.1.0-alpha.x`) is on npm under the `alpha` tag. Its source is in git history (last commit before v1: `e3ad55e`). The v1 beta is available under both `beta` and `latest`. Keep `alpha` pointing to the legacy implementation.

## Before publishing

1. `bun install --frozen-lockfile`
2. `bun run test` from the repository root.
3. `bun run pack:check`. The package tests inspect the real tarball: consumer entry points, no fake engine, no tests, no native folders.
4. `bun run docs:build`. It fails on dead links.
5. Check that the README still says what is and is not verified on physical devices.

## Publish

Use Bun for builds and publishing. Manage distribution tags with the npm CLI.

1. Authenticate with a token from the npm website in your own environment (an environment variable or an untracked `.npmrc`; see the Bun docs for the registry settings). Never commit or paste a token.
2. `bun pm whoami` must print your npm user name.
3. `bun info @hasangokce/react-native-locoray dist-tags` shows what is on the registry now.
4. From `packages/open-location`, run `bun publish --dry-run --access public --tag beta`. The default publish tag is `beta`.
5. Publish: `bun publish --access public --tag beta`. Add `--otp=<code>` if your account asks for one. `prepublishOnly` runs the full test suite and `prepack` rebuilds `build/`.
6. Run `bun info @hasangokce/react-native-locoray dist-tags` again and install the package in a clean app.
7. After verification, update `latest` to the approved beta with `npm dist-tag add @hasangokce/react-native-locoray@<version> latest`. Check both tags, tag the release commit and publish a GitHub prerelease.
8. Deprecate the alpha on the npm website (package page, Settings, Deprecate) when v1 ships.

`1.0.0` goes to `latest` only after the device checklist in [DEVICE-TESTS.md](./DEVICE-TESTS.md) has passed on physical devices.

npm versions cannot be reused. If an upload succeeds and a later check fails, look at the registry before retrying.
No npm credentials are stored in GitHub Actions.
