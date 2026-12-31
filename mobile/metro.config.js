const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// The map's style and colors are the web map's own files.
config.watchFolders.push(path.join(__dirname, '../web/src'), path.join(__dirname, '../web/public/data'));

config.resolver.assetExts.push('bin');
config.resolver.nodeModulesPaths = [path.join(__dirname, "node_modules")];
module.exports = config;
