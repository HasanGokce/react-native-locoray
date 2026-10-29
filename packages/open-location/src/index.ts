import type { NativePort } from './contracts.js';
import { createTracker } from './tracker.js';
export * from './contracts.js';
export { createTracker } from './tracker.js';
export { normalizeConfiguration } from './configuration.js';

let instance: ReturnType<typeof createTracker> | undefined;
/** Lazy loading allows importing types and using injected test ports outside React Native. */
export function getTracker(): ReturnType<typeof createTracker> {
  if (!instance) {
    const { requireNativeModule } = require('expo-modules-core') as {
      requireNativeModule<T>(name: string): T;
    };
    instance = createTracker(requireNativeModule<NativePort>('OpenLocation'));
  }
  return instance;
}
