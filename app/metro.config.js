// Metro (the bundler) config: Expo's defaults, plus 3D model files as assets
// so `require('./bike.glb')` works for the Mapbox 3D bikes.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('glb', 'gltf');

module.exports = config;
