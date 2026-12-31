const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Shared web modules use the app's Babel runtime.
config.resolver.nodeModulesPaths = [...(config.resolver.nodeModulesPaths ?? []), path.join(__dirname, 'node_modules')];
config.watchFolders.push(path.join(__dirname, '../web/src'), path.join(__dirname, '../web/public/data'));

module.exports = config;
