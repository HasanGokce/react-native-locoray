# Test Driven Development

New behavior and fixes follow RED, GREEN, REFACTOR. `packages/open-location/AGENTS.md` repeats the rules.

1. Write a test for the observable behavior. Run it and check that it fails for the right reason: the behavior is missing, not a broken import or setup.
2. Write the smallest change that makes it pass.
3. Refactor with the tests green.
4. In the change description, quote the real RED and GREEN results. Do not claim a test-first history that did not happen.

## How the tests are built

The core is pure TypeScript and talks to the platform only through one `Engine` interface. Tests use a fake engine, so they run under Node without a phone. They check what a caller can observe, not private functions and not source text.

Tests are `packages/open-location/tests/<name>.test.cjs`. They use `node:test` and `node:assert/strict` and load the compiled output from `build/`.

Core modules do not call `setTimeout`, `setInterval` or `Date.now()`. Time is passed in, because JavaScript timers do not run in a backgrounded Android app.

## Commands

From the repository root: `bun run test`. It builds the package, type-checks the public types and runs all Node tests.

For one file, from `packages/open-location`:

```sh
bun run build
node --test tests/<name>.test.cjs
```

## What these tests cannot show

A passing test with the fake engine does not prove that the Expo engine or the OS behaves the same. Anything that depends on the OS (waking a closed app, reboot, battery) is marked "unverified" until it has been seen on a physical device. Use the [device checklist](./DEVICE-TESTS.md) for that.
