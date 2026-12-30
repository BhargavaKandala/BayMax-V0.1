# Sprint 6 · Bluetooth readings and doctor verification

Use fictional profiles and readings for this pilot. Start the [local preview](https://github.com/BhargavaKandala/BayMax-V0.1#try-it-on-windows) and sign in. The standalone offline demo does not use the vitals API.

## Take one Bluetooth reading

1. Set the meter clock to India time. On Android, pair the device in **Settings**. In BayMax, open **Vitals**, select a measurement and tap **Bluetooth**. Allow Nearby devices access if prompted. Choose the paired device by name and address suffix. In a compatible browser, select the meter in the browser’s device chooser.
2. Keep the device awake and close. Start a measurement or activate the meter’s transfer mode. BayMax waits up to one minute for a single reading. A glucose meter may return its last stored result.
3. Compare the reading, units and time with the meter. Confirm the reading belongs to you, especially on a shared device. **Save** submits it to your vitals history. **Cancel** discards the preview. Existing doctor grants can include new readings.
4. If the transfer fails, check the selected measurement, permissions, meter clock and supported units. Use **Record now** or **Import CSV** when a meter requires a proprietary app.

<img src="https://raw.githubusercontent.com/BhargavaKandala/BayMax-V0.1/main/docs/screens/bluetooth.png" width="320" alt="A simulated pulse reading awaiting review before saving">

| Selection | Bluetooth Low Energy service | Accepted transfer |
| --- | --- | --- |
| Blood pressure | [Blood Pressure](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/BLS_v1.1.1/out/en/index-en.html) | Final systolic and diastolic measurement in mmHg |
| Blood glucose | [Glucose](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/GLS_v1.0.1/out/en/index-en.html) | Last stored mass concentration converted to mg/dL |
| Pulse | [Heart Rate](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/HRS_v1.0/out/en/index-en.html) | One 8-bit or 16-bit heart rate in bpm |

BayMax uses the time of receipt for pulse and for pressure readings without a timestamp. It rounds readings to whole numbers. This build excludes kPa, molar glucose transfers, continuous glucose monitoring and background collection. The Android app uses paired devices without scanning. Hardware testing is still pending.

## Verify a doctor before sharing

**Doctor** — Choose **Doctor access**, sign in and enter your registered name, medical council and registration number. Tap **Request review**. A pending application cannot generate pairing codes. A reviewer checks the registration and confirms the applicant’s identity and phone independently. Refresh to see the result.

**Reviewer** — Use the [operator guide](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/README.md#review-doctor-applications) on the API host. For manual reviews, match the record against the [Indian Medical Register](https://nmc.org.in/information-desk/indian-medical-register) or the issuing council. [Sprint 7](Sprint-7.md) adds automated checks and the doctor dashboard. Leave uncertain cases pending or reject them. Keep personal documents and registration evidence out of GitHub.

<img src="https://raw.githubusercontent.com/BhargavaKandala/BayMax-V0.1/main/docs/screens/doctor-review.png" width="320" alt="Fictional reviewed registration with its expiry, pairing button and no shared records">

**Elder** — Ask the reviewed doctor for a new pairing code and sign-in number. Open **Vitals → Doctor sharing → Add doctor**. Enter both and tap **Continue**. Choose [which vitals to share and for how long](Sprint-12.md). Select **Review sharing** and check the name, council, registration, review deadline, phone and requested access. Cancel if anything differs. Select **Approve sharing** to grant access.

**Stopping access** — Choose **Remove access** at any time. The server checks the registration on every report request. Access ends when the selected sharing period or the review expires, whichever comes first. A revoked registration also invalidates outstanding codes. A new review requires fresh elder approval. Old phone-only approvals from Sprint 5 no longer work. Copies already saved outside the app remain with their recipients.

## Reproduce the checks

With Chrome installed and the local preview running, use `npm run test:vitals` in `mobile`. It simulates a meter, submits a fictional doctor application, runs the reviewer tool against the preview database and checks both kinds of revocation. It uses no real registry or phone number.

For a GitHub exercise, find the test for a registration expiring during an active grant in [test_vitals.py](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_vitals.py). Then open [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml) and compare the API tests with the mobile packet tests. When reporting a hardware issue, include the device model, supported service and app version. Omit addresses, registration details and patient readings.
