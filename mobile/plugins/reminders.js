const { withDangerousMod, withAndroidManifest, withProjectBuildGradle } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');
module.exports = (config) => {
  const usb =
    process.env.EXPO_PUBLIC_FIREBASE_ENABLED === 'true' &&
    process.env.EXPO_PUBLIC_API_URL === 'http://127.0.0.1:8083/api/v1';
  withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application[0];
    app.$['android:allowBackup'] = 'false';
    app.$['android:usesCleartextTraffic'] = process.env.EXPO_PUBLIC_DEV_OTP ? 'true' : 'false';
    if (usb) app.$['android:networkSecurityConfig'] = '@xml/medsociete_usb';
    else if (app.$['android:networkSecurityConfig'] === '@xml/medsociete_usb')
      delete app.$['android:networkSecurityConfig'];
    return mod;
  });
  withProjectBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes('notifee/react-native/android/libs')) {
      mod.modResults.contents +=
        '\nallprojects { repositories { maven { url "$rootDir/../node_modules/@notifee/react-native/android/libs" } } }\n';
    }
    return mod;
  });
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const raw = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/raw');
      if (usb) {
        const xml = path.join(raw, '../xml');
        fs.mkdirSync(xml, { recursive: true });
        fs.writeFileSync(
          path.join(xml, 'medsociete_usb.xml'),
          '<network-security-config><base-config cleartextTrafficPermitted="false"/>' +
            '<domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">127.0.0.1</domain>' +
            '</domain-config></network-security-config>',
        );
      }
      fs.mkdirSync(raw, { recursive: true });
      fs.copyFileSync(
        path.join(mod.modRequest.projectRoot, 'assets/chime.wav'),
        path.join(raw, 'chime.wav'),
      );
      return mod;
    },
  ]);
};
