import { createTracker, type NativePort, type Configuration } from '../src/index.js';
declare const native: NativePort;
const tracker = createTracker(native);
const config: Configuration = { notifications: { events: ['started', 'stopped'] } };
void tracker.configure(config);
tracker.onLifecycle(record => {
  const value: 'configured' | 'permission-requested' | 'permission-changed' | 'starting' | 'started' | 'stopped' | 'blocked' | 'error' = record.type;
  void value;
  // @ts-expect-error Lifecycle notices must not expose coordinates.
  record.latitude;
});
// @ts-expect-error Unknown action cannot cross the bridge contract.
tracker.requestPermission('camera');
// @ts-expect-error Event names must be known lifecycle events.
tracker.configure({ notifications: { events: ['unknown'] } });
// @ts-expect-error Custom notification text needs both title and body.
tracker.configure({ notifications: { messages: { started: { title: 'Start' } } } });
void tracker.getPermissions().then(state => { const precise: boolean = state.precise; return precise; });
