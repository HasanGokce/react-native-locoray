# Locoray v1 contract

Status: initial alpha implementation; no certified device matrix yet.
The authoritative public/wire types live in `packages/open-location/src/contracts.ts`.

## Ownership and architecture

The native process owns tracking state, OS location subscriptions, SQLite queues,
and notification delivery. React subscribes to live events; it does not drive a
background timer. Disconnecting the React bridge removes its sink without stopping
the native engine. The first binding uses Expo Modules API (Swift/Kotlin), rather
than maintaining an additional React Native Codegen bridge. Bare React Native hosts
must install Expo Modules. No proprietary Transistorsoft engine is used.

## Commands and states

| Command | Preconditions | Result |
| --- | --- | --- |
| configure | not tracking or starting, valid v1 config | persist config; `configured` → `stopped` |
| requestPermission | configured, visible app | request one permission category; native permission events |
| getPermissions | none | OS permission snapshot; notification channel-level settings are not included |
| start | configured, visible app, location permission and services | `starting` → `tracking`, or `blocked` |
| stop | configured | remove native location subscription; `stopped` |
| getState | none | native snapshot; not a JS cache |
| getLocations / getHistory | limit 1–1000 | newest first; no deletion on read |
| clearLocations | none | remove locations only; keep lifecycle history |

Initial state is `unconfigured`. Repeated start while starting/tracking and repeated
stop while stopped do not duplicate lifecycle transitions. Configure while active is
rejected; stop first. A failed JS command does not poison the serialized command queue.
Android start acknowledges `starting`; the service publishes `started` after subscribing.
iOS start acknowledges `tracking` after registering Core Location, not after the first fix.
Android stop cancels even a pending start. All native state mutations run on main queues;
Android permission completion is serialized onto that queue as well.

The TypeScript API validates state payloads from configure/start/stop/getState at runtime:
known status and a finite nonnegative epoch timestamp are required. Malformed native data
rejects with TypeError rather than being accepted as a successful state snapshot. This
does not undo a command already executed by the native engine; the command queue remains
usable for a subsequent stop or state read.

`requestPermission` does not imply permission was granted. In particular iOS location
requests acknowledge that the request was issued; Apple's authorization upgrade may
be deferred. Read `getPermissions()` on app resume / permission-change events before
starting. Request `location` before `backgroundLocation`; request notification
permission separately. Rejections report an error and never represent success.

Locations: UUID id; latitude/longitude in degrees; accuracy in metres; Unix timestamp
in milliseconds. Invalid negative-accuracy fixes are discarded. Native SQLite inserts
and oldest-record eviction are transactional. Capacity defaults to 1000 locations;
history keeps 200 entries. Reads do not transfer ownership. iOS intervalMs is a hint
not used by Core Location; Android uses it as a minimum update request, not a timer
guarantee. Exact update cadence is controlled by the OS.

## Lifecycle notification contract

| Event | When | Default notice |
| --- | --- | --- |
| configured | accepted config saved | Konum takibi hazır |
| permission-requested | runtime permission request issued | İzin isteniyor |
| permission-changed | OS result / authorization callback | İzin durumu güncellendi |
| starting | accepted start command | Konum takibi başlıyor |
| started | native subscription registered / provider restored | Konum takibi başladı |
| stopped | explicit API or Android notification stop action | Konum takibi durdu |
| blocked | permission/service restriction or process recovery | Konum takibi bekliyor |
| error | location/provider/storage error | Konum takibi hatası |

Every record has an id, event type, tracking status, timestamp and stable reason code.
No raw exception messages, coordinates, tokens or user identifiers are placed in default
notification payloads. Callers own custom message content. Events are recorded before
notification submission, then emitted to JS if a sink exists. This order is not a
cross-resource transaction: storage/system failures can prevent delivery. Live JS events
are not replayed automatically; `getHistory` recovers the bounded history.

Notifications run in native code with or without a JS listener. They cover runtime
setup, not `bun install`, prebuild or app installation. Before notification permission
is granted the OS cannot show setup notices; these events remain in history and are
not replayed as alerts. Permission denial does not prevent location tracking when
location permission exists. Channel settings, Focus/DND, sound settings and OS batching
can suppress, replace or delay alerts. A stable notification id per event bounds entries;
repeated notices of the same type replace earlier entries. Delivery is best effort,
not an exactly-once push delivery guarantee.

Android: a separate low-importance foreground-service notice is always submitted while
tracking, even with `events: []`. It includes a native Stop action and does not depend on
JS. Android may display a task-manager indicator instead of a drawer notification when
POST_NOTIFICATIONS is denied. Lifecycle alerts use a separate channel. The default icon
is the application icon: production apps should supply a proper Android monochrome asset
in a future icon configuration extension. No sounds are promised per individual event;
channels and user settings control them.

iOS: local notifications, not a persistent Android-style service card. The notification
presenter preserves/forwards the host delegate's unrelated notifications. It presents
OpenLocation alerts in the foreground; hosts replacing UNUserNotificationCenter.delegate
after configuration must integrate this presenter (or reconfigure while stopped).
No background update is promised after user force-quit or arbitrary process death.

## Lifecycle boundary

| Scenario | First alpha behavior |
| --- | --- |
| Visible app | tracking plus native event notices |
| Background / locked screen | native tracking continues subject to OS permission and scheduling |
| React bridge destroyed | native engine continues in the same process |
| Android recents swipe | service declares stopWithTask=false; OEM termination still possible |
| OS process kill / Android task-manager Stop | no guaranteed final notification or automatic restart |
| User force-stop / iOS force-quit | no tracking guarantee until user opens app again |
| Relaunch after interrupted session | persisted tracking/starting becomes blocked; explicit start required |
| Device reboot | no auto-start in this alpha |

## Storage and scope

No network client, API keys, analytics, remote push, geofences, motion classifier or
boot receiver is shipped. Data stays in native app-private SQLite. iOS uses protection
until first unlock and excludes the directory from backups. Android backup exclusion
must be configured by the host; database-level encryption is not implemented. Stop
keeps existing samples; call clearLocations for explicit deletion.

The public alpha package is experimental; full native host/device checks are still
outstanding. Declared peer ranges are development targets, not a tested
compatibility matrix. Android minimum 26; iOS minimum 16.
