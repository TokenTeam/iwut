// Learn more https://docs.expo.io/guides/customizing-metro
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const { withNativewind } = require("nativewind/metro");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getSentryExpoConfig(__dirname, {
  includeWebReplay: false,
});

config.transformer.getTransformOptions = async () => ({
  transform: {
    inlineRequires: true,
  },
});

config.resolver.assetExts.push("md");

module.exports = withNativewind(config);
