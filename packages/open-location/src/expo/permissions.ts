import * as Activity from 'expo-location';
import { Location, LocationScope } from 'expo-location/next';
import { Alert, AppState } from 'react-native';
import type { Engine } from '../engine.js';
import { LocorayError, type BackgroundPermissionRationale, type ProviderState } from '../types.js';
import { toProviderState } from './mapping.js';

export async function getProviderState(): Promise<ProviderState> {
  const [foreground, background] = await Promise.all([
    Location.getForegroundPermissions(), Location.getBackgroundPermissions(),
  ]);
  return toProviderState(Location.hasLocationServicesEnabled(), foreground, background);
}

/** Resolves to whether the user agreed to be asked. */
function explain(rationale: BackgroundPermissionRationale): Promise<boolean> {
  // Without a visible activity Android shows no dialog and calls nothing back.
  if (AppState.currentState === 'background') return Promise.resolve(false);
  return new Promise((resolve) => {
    Alert.alert(rationale.title, rationale.message, [
      { text: rationale.negativeAction, style: 'cancel', onPress: () => resolve(false) },
      { text: rationale.positiveAction, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

async function requestBackground(
  platform: Engine['platform'], rationale: BackgroundPermissionRationale | undefined,
): Promise<void> {
  if (!(await Location.getForegroundPermissions()).granted) {
    throw new LocorayError('permission-denied', 'Ask for the "location" permission before "backgroundLocation".');
  }
  if (platform === 'android' && rationale) {
    const { scope } = await Location.getBackgroundPermissions();
    if (scope !== LocationScope.ALWAYS && !await explain(rationale)) return;
  }
  await Location.requestBackgroundPermissions();
}

export function createRequestPermission(
  platform: Engine['platform'], requestDebugNotifications: () => Promise<void>,
): Engine['requestPermission'] {
  return async (kind, rationale) => {
    switch (kind) {
      case 'location':
        await Location.requestForegroundPermissions();
        return;
      case 'backgroundLocation':
        await requestBackground(platform, rationale);
        return;
      case 'notifications':
        // iOS needs no notification for background location.
        if (platform === 'android') await Location.requestNotificationPermissions();
        return;
      case 'debugNotifications':
        // As in `explain`: nobody could answer, and `start()` waits for this.
        if (AppState.currentState === 'background') return;
        if (platform === 'android') await Location.requestNotificationPermissions();
        else await requestDebugNotifications();
        return;
      case 'motion':
        try {
          await Activity.requestMotionActivityPermissionsAsync();
        } catch {
          // Motion is optional: Expo throws when the app was built without it, and
          // `startActivity` then answers `false`.
        }
    }
  };
}
