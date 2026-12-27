# Firebase pilot for BayMax

The pilot uses the Android app, a local API on the Windows PC, and Google’s Firebase services. The API listens only on `127.0.0.1:8083`. Phones reach it over USB and need internet access for Firebase. Use test devices, authorized numbers and fictional profiles. No public API is hosted.

The [Firebase project](https://console.firebase.google.com/project/baymax-3a087/authentication) is `baymax-3a087` (number `551474206367`). The Android package `in.medsociete.companion` and the pilot certificate’s SHA-1 and SHA-256 fingerprints are registered. Phone sign-in is enabled with India as the only SMS destination. Android app verification uses [Play Integrity](https://developer.android.com/google/play/integrity/terms) with a [reCAPTCHA fallback](https://firebase.google.com/docs/auth/android/phone-auth).

**Start with the [no-cost check](#local-verification-without-sms).** The pilot API reached Firebase Authentication and FCM passed validation-only requests. No real SMS or device notification was sent. The [device checks](CHECKS.md) remain open. Real verification SMS requires [Blaze billing](https://firebase.google.com/docs/auth/limits).

## Connect the existing project

From the project root in PowerShell, run the following commands with the same Windows profile used to set up the SDK. The setup uses Firebase CLI 16.0.1 from `D:\MedSocieteBuild\firebase-cli`, the Android build tools and JDK 17 from `D:\MedSocieteBuild`. For a fresh environment, install the CLI with `npm.cmd install --prefix D:\MedSocieteBuild\firebase-cli firebase-tools@16.0.1`. See the [Android build prerequisites](mobile/README.md).

```powershell
$firebase = 'D:\MedSocieteBuild\firebase-cli\node_modules\.bin\firebase.cmd'
& $firebase login:list
# Use & $firebase login if the Google account with project access is missing.
.\setup-firebase.ps1
.\setup-firebase.ps1 -CheckOnly
```

If the console uses a different Google account, use `& $firebase login:add` and select it explicitly for the check with `.\setup-firebase.ps1 -Account 'your-account@example.com' -CheckOnly`. The account needs access to this project. Supply the same `-Account` for setup. The default CLI account stays unchanged.

Setup links the existing project, registers the Android package and the pilot certificate’s SHA-1 and SHA-256 fingerprints, and downloads the Android client configuration. It enables the phone provider with India as the only SMS destination and stops for review if an existing policy permits other destinations. It checks FCM with a validation-only request and reads billing status. The check-only command skips changes to Google configuration. Neither command sends a message or changes billing.

- For HTTP 403, verify the Google account used by the CLI and [Firebase console](https://console.firebase.google.com/) match. In the console choose **Create a project**, then **Add Firebase to Google Cloud project**. Select **baymax-3a087** and click **Open project**. Complete the [linking steps](https://firebase.google.com/docs/projects/use-firebase-with-existing-cloud-project) for that existing project. The [terms check](https://console.firebase.google.com/?forceCheckTos=true) is account-specific. Analytics and AI assistance are optional.
- If the Auth configuration is missing, open [Authentication](https://console.firebase.google.com/project/baymax-3a087/authentication), select **Get started** and rerun setup. Check the sign-in method and SMS region policy before testing.
- [Google requires Blaze for verification SMS](https://firebase.google.com/docs/auth/limits). Only an authorized billing owner should link billing after reviewing rates and setting budget alerts. For initial testing, use Firebase’s [fictional numbers and test codes](https://firebase.google.com/docs/auth/android/phone-auth#test-with-fictional-phone-numbers) on an isolated test project or the local emulator below. Remove any temporary test identities and numbers before wider access. Never use a personal number as a test bypass.

## Build and start the pilot

```powershell
$pilot = Join-Path $env:LOCALAPPDATA 'MedSociete\pilot'
.\build-android.ps1 -FirebaseConfig "$pilot\google-services.json"
.\verify-apk.ps1 -Apk .\BayMax-Firebase-arm64.apk -FirebaseApi 'http://127.0.0.1:8083/api/v1'
```

The pilot key and its Windows-protected password remain under the pilot directory. Keep that directory private and back up the signing key securely. The pilot and demo share an Android package ID and have different signers. Use a separate device or a clean test profile on a device without the demo installed. Uninstalling an app can erase its local records. The demo APK and browser preview retain the local code on port 8082.

The API needs [Firebase Admin Application Default Credentials](https://firebase.google.com/docs/admin/setup) with permission to read Auth users (`firebaseauth.users.get`) and send FCM messages (`cloudmessaging.messages.create`) for this project. Use a dedicated, least-privileged identity. For a [keyless local setup](https://cloud.google.com/docs/authentication/set-up-adc-local-dev-environment#sa-imp), an authorized developer can use service account impersonation with the Google Cloud CLI. A plain gcloud end-user login has limitations for Firebase Auth. If an approved credential file is already available, set `GOOGLE_APPLICATION_CREDENTIALS` to its path outside OneDrive and the repository. The Android client file is separate. Keep all private credentials out of chat, Git and the APK.

```powershell
# First install only, if the backend environment is missing
python -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-firebase.txt
# Start in a shell with DEV_OTP and FIREBASE_AUTH_EMULATOR_HOST unset
.\start-firebase.ps1
```

For a temporary test on the Windows build computer you can use the signed-in Firebase CLI instead of setting up a separate server credential. This option runs a local Node Admin SDK process under the developer account for each operation. The account must have access to BayMax. The helper keeps credentials within the Node process. It passes only a verified phone, provider, sign-in time and result to the API. Keep this option on the private USB pilot. Use a dedicated identity when hosting.

```powershell
# Installed on the build computer. Only needed when setting up a new machine.
npm.cmd install --prefix D:\MedSocieteBuild\firebase-cli firebase-tools@16.0.1 firebase-admin@13.10.0
# From the project root, after Authentication is initialized
.\start-firebase.ps1 -UseFirebaseCli
```

Startup checks Auth lookup with a random nonexistent user ID and performs an FCM dry run. The server keeps its SQLite database in the private pilot directory. Sessions expire on a server restart unless a persistent secret was supplied. For hosted deployment see the [PostgreSQL API setup](backend/README.md). Rebuild with `-ApiUrl https://your-host.example/api/v1` only after deploying the HTTPS endpoint.

## Check two Android phones

Install the verified pilot APK on authorized ARM64 test phones with Google Play services. Enable USB debugging and accept the PC connection on each phone. In a second PowerShell window, run the following commands with actual device serials.

```powershell
& 'D:\MedSocieteBuild\sdk\platform-tools\adb.exe' devices
.\connect-android.ps1 -Firebase -Serial ELDER_SERIAL
.\connect-android.ps1 -Firebase -Serial FAMILY_SERIAL
```

1. Allow notifications and alarms. Verify the [phone sign-in flow](https://firebase.google.com/docs/auth/android/phone-auth) with two separate authorized numbers. Confirm automatic verification or enter the received code. Check expired and incorrect codes are rejected.
2. Create a fictional elder schedule. Link the family account with the six-digit care code. Send a gentle reminder while the elder app is in the background. Check it appears only once. Keep both USB connections active.
3. Leave a scheduled dose unconfirmed. After five minutes and one worker interval, verify the family alert. Record the dose late and check the active alert clears. Try revoking the care link and confirm old events are unavailable.
4. FCM carries only an event ID. The signed-in recipient fetches the current details from the API. Provider acceptance alone does not show the phone displayed the notification. Check background pushes separately from foreground inbox recovery. FCM delivery and timing depend on the network and phone settings.
5. Run `.\connect-android.ps1 -Firebase -Disconnect -Serial ELDER_SERIAL` and repeat for the family phone. Stop the pilot server with Ctrl+C.

## Local verification without SMS

With the [backend virtual environment](backend/README.md) and Firebase CLI installed, run these commands from the project root. No Firebase login, billing account, Android hardware or production configuration is required.

```powershell
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt -r backend\requirements-firebase.txt
.\test-firebase.ps1
```

The test accepts only the local Auth emulator on `127.0.0.1:9099` and project `demo-medsociete`. It rejects incorrect codes, signs in two fictional users and links them in a temporary database. The API builds an Android SOS message. The test intercepts the SDK send, checks that the payload contains only an event ID and verifies that only the recipient can fetch the event. A display receipt and a person's confirmation are checked separately.

To run it on GitHub, choose **Actions → BayMax checks → Run workflow**. Open the **verify** job and expand **Test phone sign-in and simulated SOS push without SMS**. A pass confirms the local flow. Only a physical device can confirm delivery to its notification tray.

See [verification results](CHECKS.md) for coverage and outstanding device checks.
