const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
// The SDK is a local file dependency. Resolve its runtime peers from this host.
config.watchFolders = [path.resolve(__dirname, '../../packages/open-location')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
// Preserve hierarchical lookup: Expo also carries native peers in its own
// node_modules folder. Disabling it breaks standalone bundle resolution.
module.exports = config;
