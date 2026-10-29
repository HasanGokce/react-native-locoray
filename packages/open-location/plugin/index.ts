import { AndroidConfig, withGradleProperties, withInfoPlist, type ConfigPlugin } from '@expo/config-plugins';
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
  config = withGradleProperties(config, config => {
    const key = 'android.minSdkVersion';
    let minimum = 26;
    for (const item of config.modResults) {
      if (item.type === 'property' && item.key === key) {
        const current = Number(item.value);
        if (!Number.isInteger(current) || current < 1) throw new Error('Locoray: android.minSdkVersion must be a positive integer');
        minimum = Math.max(minimum, current);
      }
    }
    config.modResults = config.modResults.filter(item => !(item.type === 'property' && item.key === key));
    config.modResults.push({ type: 'property', key, value: String(minimum) });
    return config;
  });
  return withInfoPlist(config, config => {
    config.modResults.NSLocationWhenInUseUsageDescription = options.locationPermission;
    config.modResults.NSLocationAlwaysAndWhenInUseUsageDescription = options.backgroundLocationPermission;
    config.modResults.UIBackgroundModes = [...new Set([...(config.modResults.UIBackgroundModes ?? []), 'location'])];
    return config;
  });
};
export default withOpenLocation;
