// Native autolinking may run directly from Gradle, outside the Expo CLI.
// Mirror Expo's build flag so a local OTP build excludes the Firebase providers.
const firebase =
  process.env.EXPO_PUBLIC_FIREBASE_ENABLED ??
  require('@expo/env').parseProjectEnv(__dirname, { silent: true }).env
    .EXPO_PUBLIC_FIREBASE_ENABLED;
const disabled = { platforms: { android: null, ios: null } };

module.exports = {
  dependencies:
    firebase === 'true'
      ? {}
      : {
          '@react-native-firebase/app': disabled,
          '@react-native-firebase/auth': disabled,
          '@react-native-firebase/messaging': disabled,
        },
};
