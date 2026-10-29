# Delivery milestones

## Initial slice — implemented
- Typed API, validation, serialized native mutations, injectable test port.
- Native Android service, stop action, bounded SQLite queues, lifecycle notifications.
- Swift Core Location engine, local notifications, bounded SQLite queues.
- Expo autolinking configuration and idempotent permission/background-mode plugin.
- Permission snapshots, lifecycle history, MIT license and platform limitations.

## Further validation and distribution
- Android Release host and iOS simulator Release host now compile; extend to a tested device matrix.
- Run real-device notification and background/locked-screen checks in DEVICE-TESTS.md.
- Sample Expo demo with permission steps and state/history UI is available in examples/demo.
- Pin a tested Expo/RN matrix and run host builds on every pull request.
- Test permission revocation, native storage failure, process recovery and start/stop race
  on-device; add native unit/integration suites around these paths.
- Harden iOS notification delegate integration with Expo Notifications and other SDKs.
- Android permission upgrade/settings UX, monochrome icon configuration and backup policy.
- Verify registry and download assets for each alpha release.
- Set up npm trusted publishing for this GitHub repository after the initial release.

## Later
- Optional React hook, current-position API, export/delete lifecycle history.
- Significant-change / adaptive motion mode and measured battery budgets.
- Geofence contracts and platform-specific capability reporting.
- Optional retryable HTTP uploader as a separate package; no hidden uploads.
- Carefully scoped OS-relaunch support; never promise bypassing force-stop.
