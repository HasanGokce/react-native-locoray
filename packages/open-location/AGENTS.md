# Development workflow

Use Test Driven Development for new behavior and bug fixes in this package.

1. Describe the observable behavior and write a focused test first.
2. Run it and confirm it fails because the behavior is missing, not because of tooling, imports or setup (RED).
3. Write the smallest change that makes it pass (GREEN).
4. Refactor with the tests green. Run `bun run test` before delivery.
5. Report the failing command, the reason it failed, the change and the final checks. Never claim a test-first history for tests written after the code.

Test public behavior through the fake engine in `src/testing/fake-engine.ts`. Do not assert private methods or source text.
Core modules import no Expo or React Native package and never call `setTimeout`, `setInterval` or `Date.now()`; time is passed in.
Behavior that depends on the OS is marked "unverified" until it has been seen on a physical device.
Use `bun` and `bunx` only.

See `../../docs/TDD.md`.
