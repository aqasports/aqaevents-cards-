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

// The Windows app (electron-coach) is the web build: what only exists on a phone is replaced by src/desktop.
const desktop = (file) => path.join(__dirname, "src", "desktop", file);
const ON_WINDOWS = {
  "expo-secure-store": desktop("secure-store.ts"),
  "expo-media-library": desktop("media-library.ts"),
  "expo-notifications": desktop("notifications.ts"),
  "react-native-compressor": desktop("compressor.ts"),
  "barcode-detector": desktop("barcode-detector.ts"),
  "react-native-web/dist/exports/Linking/index.js": desktop("linking.ts"),
  "react-native-web/dist/exports/RefreshControl/index.js": desktop("refresh-control.tsx"),
};
config.resolver.resolveRequest = (context, name, platform) => {
  // A replacement may still load the real module.
  if (platform !== "web" || path.dirname(context.originModulePath) === desktop("")) return context.resolveRequest(context, name, platform);
  if (ON_WINDOWS[name]) return { type: "sourceFile", filePath: ON_WINDOWS[name] };
  const found = context.resolveRequest(context, name, platform);
  const inPackage = found.filePath?.split(/[\\/]node_modules[\\/]/).pop().replace(/\\/g, "/");
  return ON_WINDOWS[inPackage] ? { type: "sourceFile", filePath: ON_WINDOWS[inPackage] } : found;
};

module.exports = config;
