import type expoLocationProps from 'expo-location/plugin';
import { AndroidConfig, withInfoPlist, type ConfigPlugin } from 'expo/config-plugins';

export interface LocorayPluginOptions {
  /** iOS text for the "while using the app" location prompt. */
  locationPermission?: string;
  /** iOS text for the "always" location prompt. */
  backgroundLocationPermission?: string;
  /** iOS text for the motion and fitness prompt. */
  motionPermission?: string;
  /** Path to the Android foreground-service icon (96x96 white PNG with transparency). */
  androidNotificationIcon?: string;
}

// expo-location only exports `Props` from a path its `exports` map hides, so take it from the
// `./plugin` export instead: a renamed or removed prop fails the build.
type ExpoLocationProps = NonNullable<Parameters<typeof expoLocationProps>[0]>;

const KNOWN_OPTIONS = ['locationPermission', 'backgroundLocationPermission', 'motionPermission', 'androidNotificationIcon'];

function readText(options: Record<string, unknown>, name: string): string | undefined {
  const value = options[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Locoray: the plugin option "${name}" must be a non-blank string`);
  }
  return value;
}

const withLocoray: ConfigPlugin<LocorayPluginOptions | void> = (config, options) => {
  const given: Record<string, unknown> = options ? { ...options } : {};
  for (const key of Object.keys(given)) {
    if (!KNOWN_OPTIONS.includes(key)) {
      throw new Error(`Locoray: unknown plugin option "${key}". Known options: ${KNOWN_OPTIONS.join(', ')}`);
    }
  }
  const location = readText(given, 'locationPermission');
  const background = readText(given, 'backgroundLocationPermission');
  const motion = readText(given, 'motionPermission');
  const icon = readText(given, 'androidNotificationIcon');

  const props: ExpoLocationProps = {
    isIosBackgroundLocationEnabled: true,
    isAndroidBackgroundLocationEnabled: true,
    isAndroidForegroundServiceEnabled: true,
    isAndroidMotionActivityEnabled: true,
  };
  if (location !== undefined) props.locationWhenInUsePermission = location;
  if (background !== undefined) {
    props.locationAlwaysAndWhenInUsePermission = background;
    props.locationAlwaysPermission = background;
  }
  if (motion !== undefined) props.motionUsagePermission = motion;
  if (icon !== undefined) props.androidForegroundServiceIcon = icon;

  // expo-location and the others wrap themselves in createRunOncePlugin: the first caller wins and
  // a later call with other props is skipped. The two mods below repeat the parts Locoray cannot
  // work without, so they still apply when the app lists `expo-location` before this plugin.
  config = withInfoPlist(config, (c) => {
    const modes = Array.isArray(c.modResults.UIBackgroundModes) ? c.modResults.UIBackgroundModes : [];
    if (!modes.includes('location')) modes.push('location');
    c.modResults.UIBackgroundModes = modes;
    return c;
  });
  config = AndroidConfig.Permissions.withPermissions(config, [
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_BACKGROUND_LOCATION',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_LOCATION',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.ACTIVITY_RECOGNITION',
    'com.google.android.gms.permission.ACTIVITY_RECOGNITION',
    // expo-location's background updates throw at start() when this one is missing.
    'android.permission.RECEIVE_BOOT_COMPLETED',
  ]);

  // These are loaded when the plugin runs, from the app's own node_modules (peer dependencies).
  // Their app.plugin.js files export a module object; the plugin function is its `default`.
  const withExpoLocation: ConfigPlugin<ExpoLocationProps> = require('expo-location/app.plugin.js').default;
  const withBackgroundTask: ConfigPlugin<void> = require('expo-background-task/app.plugin.js').default;
  const withTaskManager: ConfigPlugin<void> = require('expo-task-manager/app.plugin.js').default;
  config = withExpoLocation(config, props);
  config = withTaskManager(config);
  config = withBackgroundTask(config);
  return config;
};

export default withLocoray;
