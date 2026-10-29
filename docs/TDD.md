# Test Driven Development

New behavior and fixes follow RED → GREEN → REFACTOR. The package's AGENTS.md preserves
this requirement for subsequent work. Existing alpha tests predate this requirement;
they are not retroactively described as test-first development.

## Commands

From the workspace root: `npm test` (strict build, public type tests, Node behavior tests).
For a focused cycle, from `packages/open-location`:

```sh
npm run build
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
