// The repo root holds the ERP (Next.js) with its own react. Block the root node_modules so the bundle can
// only use this app's react and react-native: a lookup that climbs out of the app fails loudly instead of
// silently picking up the ERP's copy.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

const rootNodeModules = path.resolve(__dirname, "..", "node_modules");
const escaped = rootNodeModules.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\\|\//g, "[\\\\/]");
const blockRoot = new RegExp(`^${escaped}[\\\\/].*`);
const existing = config.resolver.blockList;
config.resolver.blockList = [].concat(existing ? existing : [], blockRoot);

module.exports = config;
