# Development workflow

Use Test Driven Development for new behavior and bug fixes in this package.

1. Describe the observable behavior and add a focused regression/acceptance test first.
2. Run it before changing production code. Confirm it fails because the expected behavior
   is missing, rather than because tooling, imports or test setup are broken (RED).
3. Implement the smallest coherent change that makes the test pass (GREEN).
4. Refactor with the regression tests kept green; run `bun run test` before delivery.
5. Report the failing test/command, observed reason, change and final checks. Never claim
   a test-first history for tests written after the implementation.

Prefer public contract behavior and observable effects over private-method assertions,
source-text tests or mocks that simply repeat the implementation. Pure TypeScript tests
do not verify Kotlin/Swift runtime behavior. Native behavior changes require native tests
at the affected layer; background execution/notification delivery also require device
acceptance checks. If a native harness cannot run, state the limitation explicitly instead
of representing source compilation as a behavioral test.

Read ../../docs/TDD.md for the current cycle evidence and commands. This workflow applies
to the new package; the separately cloned reference repository is not our implementation.
