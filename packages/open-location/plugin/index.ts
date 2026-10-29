import { AndroidConfig, withInfoPlist, type ConfigPlugin } from '@expo/config-plugins';
export interface PluginOptions {
  locationPermission: string;
  backgroundLocationPermission: string;
}
const withOpenLocation: ConfigPlugin<PluginOptions> = (config, options) => {
  if (!options?.locationPermission?.trim() || !options?.backgroundLocationPermission?.trim()) {
    throw new Error('OpenLocation: supply localized locationPermission and backgroundLocationPermission explanations');
  }
  config = AndroidConfig.Permissions.withPermissions(config, [
    'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.POST_NOTIFICATIONS',
    'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_LOCATION',
  ]);
  return withInfoPlist(config, config => {
    config.modResults.NSLocationWhenInUseUsageDescription = options.locationPermission;
    config.modResults.NSLocationAlwaysAndWhenInUseUsageDescription = options.backgroundLocationPermission;
    config.modResults.UIBackgroundModes = [...new Set([...(config.modResults.UIBackgroundModes ?? []), 'location'])];
    return config;
  });
};
export default withOpenLocation;
