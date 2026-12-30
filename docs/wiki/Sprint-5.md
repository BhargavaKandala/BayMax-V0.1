# Sprint 5 · Vitals and doctor sharing

Use two browser sessions and fictional data. Start [the local preview](https://github.com/BhargavaKandala/BayMax-V0.1#try-it-on-windows). Sign in as an elder in one window and choose **Doctor access** in a private window with a different number. The local sign-in code is **123456**. The offline demo has no server connection, so these features require sign-in.

## Record and review readings

1. On the elder’s home screen, open **Vitals**. Choose **Blood pressure**, **Blood glucose** or **Pulse** and tap **Record now**. Check the units and save. Blood pressure takes two values, systolic first.
2. Record a second reading. The chart shows up to ten entries in measurement order, oldest on the left. The cards below show the last 30 days, newest first, in India time. To correct a reading, choose **Remove**, confirm deletion and enter the corrected value.
3. **My range** lets you enter your own lower and upper limits. Blood pressure has separate limits for each number. A flag means a value falls outside the limits you entered. BayMax supplies no clinical thresholds. Limits stay on this device or in the current browser session. Doctors cannot see them.

<img src="https://raw.githubusercontent.com/BhargavaKandala/BayMax-V0.1/main/docs/screens/vitals.png" alt="Four fictional blood pressure readings with the latest flagged against a sample personal range" width="340">

## Approve and stop access

1. Complete the [Sprint 6 registration review](Sprint-6.md). In **Doctor access**, choose **Create pairing code**. Give the elder the sign-in number and eight-digit code. The code works once for up to 15 minutes. A care-circle invitation cannot be used here.
2. As the elder, select **Vitals → Doctor sharing → Add doctor**. Confirm the number with the intended person. Phone sign-in does not establish professional credentials. The local demo accepts a fixed code and cannot verify ownership of a phone.
3. Enter the number and pairing code. Tap **Continue**, [choose at least one vital and an access period](Sprint-12.md), then select **Review sharing**. Leave **Also share recorded doses** off for vitals only. Turning it on adds medicine names and times recorded as taken.
4. Check the doctor’s registration, phone and permissions. Tap **Approve sharing** or **Cancel**. Approval lets the doctor see the elder’s name and the latest 30 days of selected records, including new entries. Approving the same number again replaces its previous permissions. The elder can revoke access earlier. Expired or revoked credentials also end access.
5. In the doctor window, select the elder’s name. Check that the chart is read-only. This session lasts an hour. Signing back in with the same number restores access only while the grant is active.
6. As the elder, tap **Remove access** next to that number. Subsequent requests are denied immediately. An open report checks again every five seconds while active and clears on failure. Saved copies and screenshots remain with the recipient.

## Import or export CSV

Choose **Import CSV** and paste up to 100 rows from a device export. For a single [Bluetooth reading](Sprint-6.md), use the Bluetooth button. Replace the sample dates with timestamps from the past 30 days, including a UTC offset or Z. Use whole numbers in mmHg for BP, mg/dL for GLUCOSE and bpm for PULSE.

```csv
measured_at,kind,value,diastolic
2026-12-01T08:00:00+05:30,BP,117,77
2026-12-01T08:01:00+05:30,GLUCOSE,102,
2026-12-01T08:02:00+05:30,PULSE,70,
```

A duplicate measurement type and timestamp or an invalid row rejects the entire batch. **Export CSV** downloads all three types for the past 30 days on the web or opens the Android share sheet with CSV text. Check the recipient carefully. Exported copies are independent of doctor access.

## GitHub exercise

Open [the consent tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_vitals.py) and find the test that narrows sharing from vitals and doses to vitals only. Predict what a request to the old report returns, then check the assertion. In [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), open the Firebase emulator step to find the result for doctor sign-in and revocation. To repeat the screen test with Chrome and the preview running, run `npm run test:vitals` from `mobile`.
