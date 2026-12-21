# Publishing Locoray

Source: https://github.com/HasanGokce/react-native-locoray
Package directory: `packages/open-location`. The workspace root is private; publish from the package directory only.

The alpha (`0.1.0-alpha.x`) is on npm under the `alpha` tag. Its source is in git history (last commit before v1: `e3ad55e`). The v1 beta is not published yet.

## Before publishing

1. `bun install --frozen-lockfile`
2. `bun run test` from the repository root.
3. `bun run pack:check`. The package tests inspect the real tarball: consumer entry points, no fake engine, no tests, no native folders.
4. `bun run docs:build`. It fails on dead links.
5. Check that the README still says what is and is not verified on physical devices.

## Publish

1. Log in with `npm login` in your own terminal (browser and 2FA). Never commit or paste a token.
2. Check the version and the dist-tag. `publishConfig.tag` in `packages/open-location/package.json` decides the tag. The beta needs `beta`, not `alpha` and not `latest`.
3. From `packages/open-location`: `npm publish --access public`. `prepublishOnly` runs the full test suite and `prepack` rebuilds `build/`.
4. Check `npm view @hasangokce/react-native-locoray dist-tags` and install the package in a clean app.
5. Tag the release commit (for example `v1.0.0-beta.0`) and push the tag.
6. Deprecate the alpha on npm when v1 ships.

`1.0.0` goes to `latest` only after the device checklist in [DEVICE-TESTS.md](./DEVICE-TESTS.md) has passed on physical devices.

npm versions cannot be reused. If an upload succeeds and a later check fails, look at the registry before retrying.
No npm credentials are stored in GitHub Actions.
