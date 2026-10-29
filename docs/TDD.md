# Test Driven Development

New behavior and fixes follow RED → GREEN → REFACTOR. The package's AGENTS.md preserves
this requirement for subsequent work. Existing alpha tests predate this requirement;
they are not retroactively described as test-first development.

## Commands

From the workspace root: `bun run test` (strict build, public type tests, Node behavior tests).
For a focused cycle, from `packages/open-location`:

```sh
bun run build
node --test --test-name-pattern="malformed native" tests/tracker.test.cjs
```

CI runs the full suite on pushes and pull requests. A green CI run cannot prove that a
test was written first: retain the observed RED/GREEN evidence in the change description.
Do not introduce failing production commits solely to demonstrate ordering.

## Cycle 2026-10-29: malformed native state results

Behavior: configure/start/stop/getState must reject malformed native state payloads.
A rejected start result must not block a subsequent stop. Valid Android `starting`
and initial `updatedAt: 0` remain valid.

RED: added tests before changing production code and ran `npm test`.
Observed 13 passes and 2 failures, exit 1. Both failures were `Missing expected rejection
(TypeError)`: start accepted `{ status: 'tracking', updatedAt: NaN }`; configure accepted
null. Compilation and the existing tests succeeded, isolating the behavioral gap.

GREEN: validated known tracking statuses and finite nonnegative timestamps on all four
state-returning operations. Ran `npm test`: 15 passed, 0 failed, exit 0. The invalid-payload
matrix covers null/undefined/missing data/unknown status/string/negative/infinite timestamp.

REFACTOR: consolidated state-returning command validation inside the existing serialized
queue. Reran the complete suite; result recorded in the delivery message.

These are TypeScript/native-bridge boundary tests with an injected native port. They do
not execute the Android service or Swift engine. No native implementation changed in this
cycle. Kotlin/Swift source checks from the previous milestone are compilation checks,
not native runtime tests.

## Next native cycles

Before implementing each native behavior, establish the appropriate native test harness
and observe a failing behavior test:

- Stop during Android service startup must prevent later location delivery.
- The native Stop action must work without a React event listener.
- Permission revocation must leave tracking and produce the documented blocked event.
- Persistence failure must not emit a location whose insert failed.
- iOS foreground notification forwarding must preserve host delegate completion handling.

Use Kotlin/JVM or Robolectric and Swift/XCTest at the relevant layer, plus the actual
device scenarios in DEVICE-TESTS.md. Do not replace these checks with source-string tests
or a second simulator implementation of the same production rules.

## Cycle 2026-10-29: public Locoray package artifact

RED: added tests against an actual `npm pack --ignore-scripts` tarball before updating
release metadata. `npm test` returned exit 1: 16 passed, 2 failed. The packed package
still used `react-native-open-location`, and the config plugin runtime dependency was
missing from dependencies. Consumer entry-point/native file inclusion already passed.

GREEN: set the public Locoray identity, real repository metadata and explicit public
alpha publish configuration; moved @expo/config-plugins from devDependencies to runtime
dependencies. `npm test` returned exit 0: all 18 tests passed. This verifies the packed
artifact contract, not npm ownership, authentication or native device behavior.

## Cycle 2026-10-29: personal scope and installable demo

RED: changed packed-identity acceptance to the selected personal scope before renaming
production metadata. The suite reported 17 passes / 1 failure (unscoped identity).
GREEN: renamed to `@hasangokce/react-native-locoray`; all 18 package tests passed.

For the demo control policy, wrote behavior tests against an initial no-action scaffold.
RED: 3 behavior failures / 1 pass: permissioned start, notification-denied start and stop
while starting/tracking were unavailable. GREEN: implemented readiness from the native
status and location permission, keeping commands disabled while busy; 4/4 passed.
These are control-policy tests, not a claim of rendered UI or native lifecycle coverage.

Release integration checks also exposed two issues before publication:
- `npm publish --dry-run` exported its dry-run flag into the artifact test's nested
  npm pack invocation. The real-archive test failed because no file was created.
  Explicit `--dry-run=false` on that local test pack fixed it; the full npm publish
  dry-run then passed without uploading anything.
- Full iOS host build reached JavaScript bundling and failed to resolve nested
  `expo-asset` because the demo disabled Metro hierarchical lookup. Preserving lookup
  while keeping the SDK watch folder/nodeModulesPaths fixed the resolution;
  `expo export --platform ios` then bundled 620 modules successfully.

The full Android host build then caught a minSdk mismatch (host 24 versus SDK 26).
RED: a new config-plugin regression test failed with 18 passes / 1 failure because
no minimum SDK mod existed. GREEN: the plugin now sets a floor of 26, preserves higher
values and remains idempotent; all 19 package tests pass. Actual Android Release build
then exposed a Module.runtime naming collision; renaming the private helper fixed
native compilation, and the complete standalone APK build passed.

A Swift-native configuration regression reproduced rejection of integer-valued Double
values from JavaScript dictionaries (INVALID_CONFIGURATION). After extracting existing
validation, the native test failed for the valid JS payload. Numeric validation now
accepts finite integral values, rejects boolean/fractional/out-of-range values, and the
native Swift tests pass. The SDK's notification behavior was not changed in this cycle.

After native builds generated local intermediates, the release artifact test was
extended to reject android/build, .gradle and .cxx content. RED: 18 passes / 1 failure
because the broad android directory allowlist included generated class/jar outputs.
GREEN: package files now allow only Android source/build.gradle and iOS Swift/podspec
sources alongside the compiled TypeScript API; all tests pass and the clean archive
contains 27 files (~18 kB compressed), not native build intermediates.

The actual npm upload returned registry E403: publication requires npm 2FA or an
appropriately authorized granular token. No npm version was published by that attempt.

After maintainer web authorization, npm accepted 0.1.0-alpha.0 for processing. The
first tarball retained a temporary authorization-status sentence in its README;
0.1.0-alpha.1 removes that obsolete sentence and updates published install docs.
No native tracking behavior changes in the documentation follow-up release.


## Bun workspace migration

The current workflow is Bun 1.3.14, one root bun.lock and frozen installs in CI.
Historical cycle transcripts above retain their original npm commands as evidence.
RED: running the existing package test script through Bun produced 16 passes and
3 artifact-test failures because the helper assumed npm_execpath referred to npm.
The artifact helper now uses bun pm pack and inspects the real tarball directly.
Node remains the behavior-test runtime and Expo/React Native host runtime.

GREEN: Bun workspace tests pass (19 SDK/artifact tests + 4 demo control tests).
A clean temporary workspace, with no existing node_modules or native outputs, passed
`bun install --frozen-lockfile`, the same 23 tests and Android Expo export (618 modules).
`bun run pack:check` inspects the SDK workspace and reports the expected 27-file archive.
The CI install/build/test/pack and Expo CLI commands now use Bun; npm remains the
registry publishing/authentication CLI. No native tracking code changed in this cycle.
