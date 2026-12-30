const {
  withDangerousMod,
  withAndroidManifest,
  withProjectBuildGradle,
  withMainApplication,
} = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');
module.exports = (config) => {
  withMainApplication(config, (mod) => {
    const anchor = 'PackageList(this).packages.apply {';
    const source = mod.modResults.contents;
    if (!source.includes(anchor)) throw Error('Missing Android package registration point');
    if (!source.includes('add(VitalPackage())'))
      mod.modResults.contents = source.replace(anchor, anchor + '\n              add(VitalPackage())');
    return mod;
  });
  const usb =
    process.env.EXPO_PUBLIC_FIREBASE_ENABLED === 'true' &&
    process.env.EXPO_PUBLIC_API_URL === 'http://127.0.0.1:8083/api/v1';
  withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application[0];
    const permissions = (mod.modResults.manifest['uses-permission'] ??= []);
    for (const name of ['BLUETOOTH', 'BLUETOOTH_CONNECT']) {
      const permission = 'android.permission.' + name;
      if (!permissions.some((item) => item.$['android:name'] === permission))
        permissions.push({
          $: {
            'android:name': permission,
            ...(name === 'BLUETOOTH' ? { 'android:maxSdkVersion': '30' } : {}),
          },
        });
    }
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
      const src = path.join(raw, '../../java/in/medsociete/companion');
      fs.mkdirSync(src, { recursive: true });
      fs.copyFileSync(path.join(__dirname, 'VitalBluetooth.kt'), path.join(src, 'VitalBluetooth.kt'));
      fs.copyFileSync(path.join(__dirname, 'ReportExport.kt'), path.join(src, 'ReportExport.kt'));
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
