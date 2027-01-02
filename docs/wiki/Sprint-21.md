# Sprint 21 · Reminders, relayed video and visit summaries

This pilot uses fictional profiles. Start with a [booked appointment](Sprint-20.md). Nobody needs to record the call or upload a transcript.

## Before the visit

An **Upcoming visit** card appears on the elder’s home screen and the doctor’s dashboard from ten minutes before the visit through its scheduled end. Choose **Video appointments** to review the time in IST. **Join video visit** opens five minutes early. If a time changes, the next sync replaces the reminder.

On Android, enable notifications and open the calendar after signing in. The app schedules a local alert ten minutes before each synced booking when capacity allows. A booking made inside that window shows the in-app card. The notification contains no names, medical notes or room links. Medication alarms take priority. Permission restrictions can delay an alert. An offline phone can retain an old reminder until it reconnects and syncs. Check the calendar before joining. Web reminders appear while the app is open.

## During the visit

Each participant opens the room from their own calendar. On Android the browser requests camera and microphone access. For the hosted configuration, **Connected via relay** means the call uses the configured TURN server. If the relay is unavailable, check the connection and reopen the visit. BayMax does not switch a relay-only call to a direct connection.

| Reminder on the elder’s home screen | Relay test with a moving test pattern |
| --- | --- |
| ![Upcoming visit with the date and time in IST](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/visit-reminder.png) | ![Browser call with a synthetic camera and relay status](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/visit-relay.png) |

## After the visit

1. Choose **Leave visit**. Both browsers must report a connection before BayMax makes the visit eligible. An interrupted session may need up to 30 seconds to clear. A cancelled booking cannot receive a summary.
2. The verified doctor opens **Video appointments → Visit summaries → Write summary**. Enter what you discussed and optional next steps. Use **Review summary** to check the patient, appointment and wording. **Back** lets you revise the note. Keep the screen open while writing. Drafts are held in memory and cleared on leaving the app or losing access.
3. **Share and finish visit** sends the final summary and closes the booking. The doctor can share one summary within seven days of the first confirmed connection, while their registration remains valid. Shared text cannot be edited. The doctor’s access ends after that window or when verification lapses.
4. The elder opens **Video appointments → Visit summaries**. The note stays in this list beyond the calendar’s seven-day history. **Remove summary → Erase for both** clears its text from both accounts. Appointment and removal timestamps remain. Copies saved elsewhere cannot be recalled. See [Sprint 22](Sprint-22.md) for pilot prescriptions, follow-ups and PDF access.

| Doctor reviews the recipient and text | Elder reads the shared summary |
| --- | --- |
| ![Fictional summary awaiting approval](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/visit-preview.png) | ![Shared summary and removal option](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/visit-received.png) |

Caregivers and unrelated doctors cannot open these notes. Summaries do not change medicines or grant access to vital readings. [Written consultations](Sprint-19.md) still use their own question and reply flow.

## What runs today

Both Android test builds use the local API. The [local HTTPS test](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/check_relay.py) used a private TURN server and two separate Chrome sessions. The [deployment guide](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/deploy/README.md) covers the future hosted setup. No public endpoint or paid service was enabled. Two physical phones on separate networks remain untested.

## GitHub exercise

Open [the summary tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_visits.py) and find the competing submissions test. Use **History** to see where it landed. Compare [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions) with [local results](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md). The concurrency and relay tests run locally. When reporting an issue, describe the action and expected result with fictional details. Keep patient information, room links and credentials out of GitHub.

[Sprint tracker](Sprint-tracker.md) · [Project guide](Home.md)
