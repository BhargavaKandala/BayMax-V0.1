# Android development

The native app targets Android with Expo SDK 54. Use an Android development build for SQLite, Notifee, exact alarms, and native speech. Expo Go cannot load the custom native modules.

## Connect the test APK to the local preview

The standalone test APK opens the offline demo without a computer. Its normal sign-in screen expects the Windows preview at `http://127.0.0.1:8082/api/v1`. The phone needs a USB connection to reach the computer's loopback address.

1. In the project root, start `.\preview.ps1`. Leave it running.
2. Install the ARM64 test APK on a test phone. Connect the phone to your own computer by USB, enable USB debugging and authorize that computer on the phone.
3. From a second PowerShell window in the project root run `.\connect-android.ps1`. The helper looks for Android platform tools, checks the server, and forwards port 8082 only. It does not install anything on the phone. For multiple devices, use `-Serial <device-id>` for each. The equivalent command is `adb reverse tcp:8082 tcp:8082`.
4. Sign out of demo mode. Set up an elder on the phone and a caretaker in [the browser](http://127.0.0.1:8082) using different fictional numbers and test code **123456**. The elder's invite code is a separate value. Keep both views open to try a family reminder.
5. Run `.\connect-android.ps1 -Disconnect` when finished. Disconnect the phone and turn off USB debugging. Repeat step 3 after reconnecting.

## Rebuild the standalone demo on Windows

From the project root, run `.\build-android.ps1`. The default tools are in `D:\MedSocieteBuild` on the build computer. For another computer use a short writable path, for example `.\build-android.ps1 -BuildRoot C:\msbuild -Sdk C:\Android\Sdk -Jdk C:\Java\jdk17`. Supply Node 22.13+ or 24, JDK 17, Android platform 36, build tools 36.0.0 and 35.0.0, NDK 27.1.12297006, CMake 3.22.1 and platform tools. Gradle uses the generated wrapper if a local Gradle 8.14.3 installation is absent. Initial package downloads require internet.

The script stages a fresh source copy, installs pinned dependencies and runs Expo prebuild. It uses the ARM64 release variant with compressed native libraries, a development signing key, local OTP and loopback HTTP. Each build keeps its isolated working directory and replaces the test APK in the project root only after verification. Run `.\verify-apk.ps1` to check an existing demo package. Never distribute this build as a production release.

## Local Android emulator

Install a compatible Android SDK, JDK 17 and Android emulator. Start the API in local test mode as described in [the backend guide](../backend/README.md). Then run these commands from `mobile`.

```powershell
npm ci
$env:EXPO_PUBLIC_DEV_OTP='123456'
$env:EXPO_PUBLIC_API_URL='http://10.0.2.2:8000/api/v1'
$env:EXPO_PUBLIC_FIREBASE_ENABLED='false'
npm run android
```

On a USB-connected phone, use `adb reverse tcp:8000 tcp:8000` and set the API URL to `http://127.0.0.1:8000/api/v1`. Keep the development backend on loopback.

## Firebase build

Use the [pilot setup and build guide](../FIREBASE.md) for the existing BayMax project. The Firebase APK has a separate signer and uses the live provider only. The local browser preview retains simulated codes.

The build script copies the registered Android configuration into its isolated build directory. It sets `EXPO_PUBLIC_FIREBASE_ENABLED=true`, removes `EXPO_PUBLIC_DEV_OTP` and uses the USB pilot by default. To target a hosted API, supply the HTTPS URL ending in `/api/v1` with `-ApiUrl`. Rebuild the native client for any configuration change. Public Expo variables are visible inside the app. They must never hold provider secrets.

The Android config plugin adds the Sound-generated notification resource and Notifee's local Maven repository. The app configuration blocks microphone, camera and overlay permissions. `plugins/offline-voice.js` adapts the pinned Expo Speech Android binding at install time to exclude network voices, require the selected local voice and pass the chosen volume. The Android autolinking settings in `package.json` force `expo-speech` to compile from that source. If dependency scripts were skipped, run `node plugins/offline-voice.js` before building. Download offline language packs in the phone's speech settings. Language selection plays a greeting when a local voice is available.

The scheduler uses India time and plans a seven-day window. It registers up to the nearest 50 Android alarms and replenishes the window on delivery, foreground entry or schedule updates. Without exact-alarm permission, Android can delay reminders. Sound, volume, lock-screen display, battery restrictions and voice availability also depend on device settings. An invite opens the phone's message composer for the user to send. There is no automated SMS fallback.

## Development checks

```powershell
npm run typecheck
npm test
npx tsx --test tests/api.contract.ts
npm run build
```

The contract test starts a separate API instance against temporary data and expects the backend virtual environment. With the preview running, `npm run test:browser` exercises two synthetic accounts in Chrome. `npm run test:escalation` checks the real minute worker and the caretaker's active alert. Both create fictional test records in the local preview database. `npm run test:languages` runs the offline demo in each of the six languages. Use `../preview.ps1 -Rebuild` to regenerate the browser bundle.

The medicine autocomplete list is a spelling aid. Four product examples come from the supplied plan. The remaining generic names were checked against the [National List of Essential Medicines](https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadConsumer/nlem2022.pdf), [Jan Aushadhi list](https://janaushadhi.gov.in/Data/pmbjp-book.pdf), or [CDSCO database](https://cdscoonline.gov.in/CDSCO/soam/drug_data.jsp). All instructions and quantities are entered manually.
