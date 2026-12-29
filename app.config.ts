// Load environment variables with proper priority (system > .env)
import "./scripts/load-env.js";
import type { ExpoConfig } from "expo/config";
import appIdentity from "./constants/app-identity.json";

// Share this managed ID with Firebase's native verification-link settings.
const bundleId = appIdentity.managedAppBundleId;
// Extract timestamp from bundle ID and prefix with "manus" for deep link scheme
// e.g., "space.manus.my.app.t20240115103045" -> "manus20240115103045"
const timestamp = bundleId.split(".").pop()?.replace(/^t/, "") ?? "";
const schemeFromBundleId = `manus${timestamp}`;

const env = {
  // App branding - update these values directly (do not use env vars)
  appName: "StuTor",
  appSlug: "stutor-20261228-8f4d2a7c",
  // Use the canonical launcher asset for managed project branding as well.
  logoUrl: "./assets/images/icon.png",
  scheme: schemeFromBundleId,
  iosBundleId: bundleId,
  androidPackage: bundleId,
};

// Native release builds do not have a Metro host from which to derive the API
// origin. Keep the managed deployment reachable by default while allowing a
// dedicated build environment to override it explicitly.
const productionApiBaseUrl = "https://stutor-3aup6e5u.manus.space";
export function resolveConfiguredApiBaseUrl(
  configuredValue: string | undefined,
  isDevelopment: boolean,
): string {
  const configured = configuredValue?.trim();
  const isEphemeralPreviewOrigin = configured?.includes(".manus.computer") ?? false;
  if (configured && !isEphemeralPreviewOrigin) return configured.replace(/\/+$/, "");
  // In managed development the app resolves Metro's 8081 host to API port
  // 3000 at runtime. Never silently send dev traffic to production or a stale
  // preview origin when that host isn't available.
  if (isDevelopment) return "";
  return productionApiBaseUrl;
}

const isDevelopmentBuild =
  process.env.NODE_ENV === "development" || process.env.EAS_BUILD_PROFILE === "development";
const resolvedApiBaseUrl = resolveConfiguredApiBaseUrl(
  process.env.EXPO_PUBLIC_API_BASE_URL,
  isDevelopmentBuild,
);

// Expo serializes this browser-safe subset into native and web bundles. The server-only
// MANUS_API_KEY and MANUS_JWT_SECRET must never enter this object.
const publicRuntime = {
  oauthPortalUrl:
    process.env.MANUS_OAUTH_PORTAL_URL ??
    process.env.VITE_OAUTH_PORTAL_URL ??
    process.env.EXPO_PUBLIC_OAUTH_PORTAL_URL ??
    "",
  oauthServerUrl:
    process.env.MANUS_OAUTH_API_URL ??
    process.env.OAUTH_SERVER_URL ??
    process.env.EXPO_PUBLIC_OAUTH_SERVER_URL ??
    "",
  appId:
    process.env.MANUS_PROJECT_ID ??
    process.env.VITE_APP_ID ??
    process.env.EXPO_PUBLIC_APP_ID ??
    "",
  apiBaseUrl: resolvedApiBaseUrl,
};

const config: ExpoConfig & { logoUrl: string } = {
  name: env.appName,
  slug: env.appSlug,
  logoUrl: "./assets/images/icon.png",
  version: "1.0.1",
  extra: {
    ...publicRuntime,
    eas: {
      projectId: "052550dc-606f-4831-8b8f-ec94d3dc7675",
    },
  },
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: [env.scheme, "stutor"],
  userInterfaceStyle: "automatic",
  backgroundColor: "#072359",
  ios: {
    supportsTablet: true,
    bundleIdentifier: env.iosBundleId,
    "infoPlist": {
        "ITSAppUsesNonExemptEncryption": false
      }
  },
  android: {
    googleServicesFile: "./google-services.json",
    backgroundColor: "#072359",
    adaptiveIcon: {
      backgroundColor: "#072359",
      // Adaptive foregrounds must be transparent; the previous full-bleed
      // foreground/background pair could be flattened as a blank icon by
      // some Android launchers.
      foregroundImage: "./assets/images/android-icon-monochrome.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    package: env.androidPackage,
    permissions: ["POST_NOTIFICATIONS"],
    // Resize the React Native viewport instead of panning the whole window. The
    // chat/TIRA composers are flex siblings of their lists and remain docked
    // inside the reduced viewport while Android's IME is visible.
    softwareKeyboardLayoutMode: "resize",
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          {
            scheme: env.scheme,
            host: "*",
          },
          {
            scheme: "stutor",
            host: "*",
          },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  web: {
    bundler: "metro",
    output: "static",
    favicon: "./assets/images/stutor-favicon-48.png",
    name: "StuTor",
    shortName: "StuTor",
    description: "StuTor learning, tutoring, messaging, schedules, games, and progress tools.",
    themeColor: "#072359",
    lang: "en",
  },
  plugins: [
    "expo-asset",
    ["expo-router", { asyncRoutes: false }],
    "expo-font",
    "react-native-compressor",
    ["expo-status-bar", { style: "light", hidden: false }],
    ["expo-navigation-bar", { enforceContrast: false, style: "light", hidden: false }],
    ["expo-media-library", {
      photosPermission: "Allow StuTor to show the photos and videos you choose in chat.",
      savePhotosPermission: false,
      granularPermissions: ["photo", "video"],
      isAccessMediaLocationEnabled: false,
      preventAutomaticLimitedAccessAlert: true,
    }],
    ["expo-image-picker", {
      photosPermission: "Allow StuTor to select photos and videos for your chat.",
      cameraPermission: "Allow StuTor to take a photo when you choose the camera.",
      microphonePermission: "Allow StuTor to record voice messages when you choose the microphone.",
    }],
    ["expo-camera", {
      cameraPermission: "Allow StuTor to use the camera for photos and connection QR codes when you choose.",
      microphonePermission: "Allow StuTor to record voice messages when you choose the microphone.",
      recordAudioAndroid: false,
      barcodeScannerEnabled: true,
    }],
    [
      "expo-splash-screen",
      {
        image: "./assets/images/stutor-logo-dark.png",
        imageWidth: 180,
        resizeMode: "contain",
        backgroundColor: "#072359",
      },
    ],
    [
      "expo-notifications",
      {
        sounds: [
          "./assets/sounds/alert.mp3",
          "./assets/sounds/message.mp3",
          "./assets/sounds/timer_complete.mp3",
          "./assets/sounds/arcade.mp3",
          "./assets/sounds/golden_brown.mp3",
          "./assets/sounds/mood.mp3",
          "./assets/sounds/morning.mp3",
          "./assets/sounds/mystery.mp3",
          "./assets/sounds/rock_star.mp3",
          "./assets/sounds/synth.mp3",
        ],
      },
    ],
    "expo-web-browser",
    "expo-sharing",
    "expo-secure-store",
    [
      "expo-audio",
      {
        microphonePermission: "Allow $(PRODUCT_NAME) to access your microphone.",
      },
    ],
    [
      "expo-video",
      {
        supportsBackgroundPlayback: true,
        supportsPictureInPicture: true,
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          buildArchs: ["armeabi-v7a", "arm64-v8a"],
          minSdkVersion: 24,
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
};

export default config;
