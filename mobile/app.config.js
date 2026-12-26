const firebase = process.env.EXPO_PUBLIC_FIREBASE_ENABLED === 'true';
const api = process.env.EXPO_PUBLIC_API_URL || '';
if (
  firebase &&
  (process.env.EXPO_PUBLIC_DEV_OTP ||
    (!/^https:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?\/api\/v1$/.test(api) &&
      api !== 'http://127.0.0.1:8083/api/v1'))
) {
  throw new Error('Firebase builds require an HTTPS API or the USB pilot and no test OTP.');
}
module.exports = {
  name: 'BayMax',
  slug: 'baymax',
  scheme: 'medsociete',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  platforms: ['android', 'web'],
  android: {
    package: 'in.medsociete.companion',
    minSdkVersion: 29,
    ...(firebase ? { googleServicesFile: './google-services.json' } : {}),
    blockedPermissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
    ],
    permissions: [
      'SCHEDULE_EXACT_ALARM',
      'USE_FULL_SCREEN_INTENT',
      'RECEIVE_BOOT_COMPLETED',
      'POST_NOTIFICATIONS',
      'VIBRATE',
    ],
  },
  web: { bundler: 'metro', output: 'single', favicon: './assets/favicon.png' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-sqlite',
    'expo-font',
    ['expo-audio', { recordAudioAndroid: false, microphonePermission: false }],
    ...(firebase ? ['@react-native-firebase/app', '@react-native-firebase/auth'] : []),
    './plugins/reminders.js',
  ],
};
