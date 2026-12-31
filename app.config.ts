import { execSync } from "child_process";
import type { ExpoConfig } from "expo/config";

const PROFILE = process.env.EAS_BUILD_PROFILE;
const COMMIT = execSync("git rev-parse --short HEAD").toString().trim();
// 仅在构建时生效，与 JS 层的 IS_DEV 无关
const IS_DEV = !PROFILE || PROFILE === "development";
// 测试包体允许访问任意 HTTP 地址
const ALLOW_UNRESTRICTED_HTTP =
  !PROFILE || PROFILE === "development" || PROFILE === "preview";

const config: ExpoConfig = {
  name:
    process.env.EAS_BUILD_PLATFORM === "ios"
      ? "iwut"
      : IS_DEV
        ? "掌上吾理 Dev"
        : "掌上吾理",
  slug: "iwut",
  version: "0.3.39",
  githubUrl: "https://github.com/TokenTeam/iwut",
  runtimeVersion: {
    policy: "appVersion",
  },
  updates: {
    url: "https://expo.tokenteam.net/api/updates/019da0ce-9cda-76dc-b440-0c6a45d38292/manifest",
    checkAutomatically: "ON_LOAD",
    ...(PROFILE && {
      requestHeaders: {
        "expo-channel-name": PROFILE,
      },
    }),
    ...(!IS_DEV && {
      codeSigningCertificate: "./assets/certificate.pem",
      codeSigningMetadata: {
        keyid: "main",
        alg: "rsa-v1_5-sha256",
      },
    }),
  },
  platforms: ["ios", "android"],
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: ["iwut"],
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: IS_DEV ? "dev.tokenteam.iwut.dev" : "dev.tokenteam.iwut",
    supportsTablet: true,
    infoPlist: {
      CFBundleDisplayName: IS_DEV ? "掌上吾理 Dev" : "掌上吾理 Pro",
      ITSAppUsesNonExemptEncryption: false,
      NSSupportsLiveActivities: true,
      NSLocationWhenInUseUsageDescription:
        "用于在连接校园网时读取当前 Wi-Fi 相关信息并完成网络认证",
      NSAppTransportSecurity: ALLOW_UNRESTRICTED_HTTP
        ? {
            NSAllowsArbitraryLoads: true,
          }
        : {
            NSAllowsArbitraryLoadsInWebContent: true,
            NSAllowsLocalNetworking: true,
            NSExceptionDomains: {
              "whut.edu.cn": {
                NSExceptionAllowsInsecureHTTPLoads: true,
                NSIncludesSubdomains: true,
              },
              "223.5.5.5": {
                NSExceptionAllowsInsecureHTTPLoads: true,
                NSIncludesSubdomains: false,
              },
              "172.30.21.100": {
                NSExceptionAllowsInsecureHTTPLoads: true,
                NSIncludesSubdomains: false,
              },
            },
          },
    },
    entitlements: {
      "com.apple.security.application-groups": ["group.dev.tokenteam.iwut"],
      "keychain-access-groups": [
        "$(AppIdentifierPrefix)dev.tokenteam.iwut.wlan",
      ],
    },
  },
  android: {
    predictiveBackGestureEnabled: true,
    package: IS_DEV ? "dev.tokenteam.iwut.dev" : "dev.tokenteam.iwut",
    adaptiveIcon: {
      backgroundColor: "#FFFFFF",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      monochromeImage: "./assets/images/android-icon-foreground.png",
    },
  },
  locales: {
    en: "./assets/locales/app-meta-en.json",
  },
  plugins: [
    ...(IS_DEV
      ? ([
          ["expo-dev-client", { launchMode: "launcher" }],
        ] satisfies NonNullable<ExpoConfig["plugins"]>)
      : []),
    "expo-router",
    ["expo-notifications", { enableRemoteNotifications: false }],
    "expo-app-intents",
    "expo-font",
    "expo-status-bar",
    "expo-web-browser",
    "expo-asset",
    "expo-image",
    [
      "expo-camera",
      {
        cameraPermission: "用于扫一扫功能扫描二维码，识别并导入分享内容",
      },
    ],
    "expo-secure-store",
    "expo-sharing",
    "expo-background-task",
    ["expo-observe", { consent: "not-granted" }],
    [
      "expo-localization",
      {
        supportedLocales: {
          ios: ["zh-Hans", "en"],
          android: ["zh-Hans", "en"],
        },
      },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/images/icon.png",
        imageWidth: 200,
        backgroundColor: "#FFFFFF",
        dark: { backgroundColor: "#151718" },
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          buildExpoModulesCoreFromSource: true,
          buildArchs: [
            "arm64-v8a",
            ...(process.env.ANDROID_MULTIABI === "1"
              ? ["x86", "armeabi-v7a"]
              : []),
          ],
          useLegacyPackaging: false,
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          usesCleartextTraffic: ALLOW_UNRESTRICTED_HTTP,
        },
      },
    ],
    "./plugins/with-sentry-filter.js",
    [
      "@sentry/react-native",
      {
        url: "https://sentry.io/",
        organization: "tokenteam",
        project: "iwut",
        useNativeInit: true,
        disableAutoUpload: IS_DEV,
        options: {
          dsn: "https://0f066a713018f1ebe6c9b498f5883714@o4512173031227392.ingest.us.sentry.io/4512173035552768",
          enabled: !IS_DEV,
          environment: PROFILE ?? "development",
          enableAutoSessionTracking: false,
          enableNativeCrashHandling: !IS_DEV,
          enableNdk: !IS_DEV,
          enableTombstone: !IS_DEV,
          tracesSampleRate: 0,
        },
        experimental_android: {
          enableAndroidGradlePlugin: true,
          includeProguardMapping: true,
          autoUploadProguardMapping: true,
          uploadNativeSymbols: true,
          autoUploadNativeSymbols: true,
          includeNativeSources: false,
          includeSourceContext: false,
        },
      },
    ],
    "@bacons/apple-targets",
    "./plugins/with-blurview-repo.js",
    "./plugins/with-gradle-props.js",
    ...(ALLOW_UNRESTRICTED_HTTP
      ? []
      : ["./plugins/with-network-security-config.js"]),
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
    inlineModules: {
      watchedDirectories: ["app-intents"],
    },
  },
  extra: {
    router: {},
    eas: {
      projectId: "db91117d-c051-4555-a16b-7a996823672e",
    },
    commit: COMMIT,
  },
  owner: "tokenteam",
};

export default config;
