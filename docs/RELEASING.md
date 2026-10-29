# Publishing Locoray

Source repository: https://github.com/HasanGokce/react-native-locoray
Package directory: `packages/open-location`
First version: `0.1.0-alpha.0`; npm dist-tag: `alpha`; access: public.

The workspace root is private; publish from the package directory only.
A public alpha is downloadable by anyone, but remains experimental. Keep the device
and full native host verification limits explicit in the README and release notes.

1. Run `npm ci --legacy-peer-deps` and `npm test` inside the package directory.
2. Review `npm pack --dry-run`. Tests inspect the real tarball, consumer entry points,
   native source inclusion and the plugin's runtime dependency.
3. Authenticate in your own terminal using `npm login`; complete browser/2FA verification.
   Never commit an npm token or paste one into chat.
4. Confirm `npm whoami` and `npm view react-native-locoray versions` (404 is expected
   before the first publication, but is not a reservation or permission guarantee).
5. Run `npm publish --access public --tag alpha` from `packages/open-location`.
   prepublishOnly runs the complete package suite; prepack rebuilds the JavaScript.
6. Verify `npm view react-native-locoray@alpha version` and a clean consumer install.
7. Tag the exact release commit `v0.1.0-alpha.0`, matching the podspec source tag,
   and push that tag. Update README publication status only after registry verification.

npm versions cannot be reused. If upload succeeds and a later verification fails,
inspect the registry before retrying. Do not move `latest` to an experimental alpha.

For future CI releases, configure npm trusted publishing for this repository and the
specific release workflow. No npm credentials are currently stored in GitHub Actions.
