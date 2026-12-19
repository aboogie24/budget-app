import { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'budget-app',
  slug: 'coupleflow',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'budgetapp',
  userInterfaceStyle: 'automatic',
  ios: {
    appleTeamId: 'X7735PS4KS',
    supportsTablet: true,
    bundleIdentifier: 'com.github.aboogie.budgetapp',
    usesAppleSignIn: true,
    // The app only uses the encryption built into iOS (HTTPS, system crypto), so Apple's export
    // question does not apply. Mirrors ITSAppUsesNonExemptEncryption in ios/budgetapp/Info.plist.
    config: { usesNonExemptEncryption: false },
  },
  android: {
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundColor: '#F3F0EA',
    },
    package: 'com.github.aboogie.budgetapp',
  },
  web: {
    bundler: 'metro',
    output: 'static' as const,
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#0f172a',
      },
    ],
    [
      'expo-build-properties',
      {
        ios: {
          appleTeamId: 'X7735PS4KS',
          deploymentTarget: '16.4',
          // iOS 27 stops an app at launch unless it uses the scene life cycle. Mirrored by hand in
          // ios/budgetapp/AppDelegate.swift and Info.plist, because ios/ is checked in.
          enableSceneSupport: true,
        },
      },
    ],
    'expo-font',
    'expo-apple-authentication',
    'expo-web-browser',
    '@react-native-community/datetimepicker',
  ],
  experiments: {
    typedRoutes: true,
  },
  owner: 'alfred2424s-organization',
  runtimeVersion: '1.0.0',
  updates: {
    url: 'https://u.expo.dev/15c3004a-989d-45ed-ae17-903dae308ca9',
  },
  extra: {
    API_URL: process.env.EXPO_PUBLIC_API_URL, // unset → apiClient derives from Metro host in dev
    GOOGLE_IOS_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '',
    GOOGLE_ANDROID_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '',
    GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
    // Apple Services ID for the web app; while empty the web Apple button stays hidden.
    APPLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_APPLE_WEB_CLIENT_ID ?? '',
    router: {},
    eas: {
      projectId: '15c3004a-989d-45ed-ae17-903dae308ca9',
    },
  },
});
