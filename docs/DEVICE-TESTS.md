# Device acceptance tests (not yet executed)

Use a development build; Expo Go does not contain this native module.
Perform on a real iPhone and Android device, then repeat in release builds.

1. Fresh install: configure, request notifications, request foreground location, then
   separately request background permission. Verify OS prompts, history and permission
   snapshots. Notices before notification grant are history-only.
2. With granted permissions, start in foreground. Verify started state, a recorded fix,
   lifecycle alert and Android foreground-service notice.
3. Lock screen / background for a walking route. Confirm native samples continue and
   lifecycle notices do not need a JS listener. Measure battery, sample gaps and accuracy.
4. Stop from JS; verify no new samples and stopped notice. On Android repeat via the
   notification Stop action with React disconnected.
5. Rapid start/stop while service is launching: final state must stay stopped with no
   restarted subscription. Repeat start and stop; no duplicate transitions.
6. Deny notification permission: location can run but notification presentation follows OS
   restrictions. Deny/revoke location: no tracking success claim; inspect blocked state.
7. Disable/re-enable providers; inspect state/alerts. Simulate storage-full and verify
   no falsely emitted location event whose insert failed.
8. Swipe recents, task-manager Stop, force-stop, OS kill and reboot as separate cases.
   Do not treat them as equivalent. Relaunch interrupted sessions: blocked, explicit start.
9. Pair with the host's notification SDK. Verify foreground notices and unrelated remote
   notifications both reach the intended delegate and completion handlers exactly once.
10. Fill local queue beyond configured capacity; newest entries survive. Read history,
    clear locations and verify history is retained. Verify backup/data protection policy.

Record device, OS, build type, permission choices, expected/actual behavior and artifacts.
Do not publish a supported matrix based on simulator or source compilation alone.
