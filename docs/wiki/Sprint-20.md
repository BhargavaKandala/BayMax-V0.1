# Sprint 20 · Book a video visit

A verified doctor can publish a free **15-minute** appointment. An elder can choose a time, change it or cancel it. Both join from their own BayMax calendars. The pilot uses India Standard Time (IST) and needs a connection. Use fictional profiles only. For urgent help, contact emergency services immediately.

## Make a test booking

1. Start the [Windows preview](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/README.md#try-it-on-windows). Use separate browser profiles for the two accounts. On Android use the [USB connection](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/README.md#connect-the-test-apk-to-the-local-preview). Sign in with an account to see **Video appointments**. The offline demo has no calendar.
2. As a doctor with a [reviewed registration](Sprint-6.md), open **Video appointments → Offer a time**. Choose a day in the next 14 days, enter a future time using the 24-hour clock and select **Publish free slot**. For a quick test, choose four minutes from now. Signed-in elders can see your name, council, registration and open times.
3. As the elder, select **Video appointments → Find a time** on the home screen. Check the doctor, date and time. Use **Back** to change your choice or **Confirm booking** to share your name and the appointment time with this doctor. A booking grants no access to medicines, vitals, written questions or reports.
4. Check **Appointment confirmed** on your calendar. The doctor can use **Refresh** to see the booking. The calendar refreshes while open. [Sprint 21](Sprint-21.md) adds appointment reminders and summaries.

| Find an opening | Review before confirming |
| --- | --- |
| ![Two available times in India](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/appointment-slots.png) | ![Review a free appointment and who sees the booking](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/appointment-booking.png) |

## Change or cancel

Before the start, choose **Reschedule** to select another time with the same doctor. If someone else takes it first, the existing appointment stays in place. BayMax blocks overlapping visits. Either participant can use **Cancel time → Yes, cancel**. A cancelled time stays closed until the doctor publishes a new slot. **Recent history** shows the last seven days. The server retains booking records after they leave this view.

## Join the call

1. Starting five minutes early, each person chooses **Join video visit → Open video room**. A browser opens. Keep the link private. It works once for up to 90 seconds. If it expires, reopen the appointment.
2. In a private space, tap **Enable camera and join** and approve browser access. Wait for **Connected**. If audio is blocked, select **Play audio**.
3. Use **Mute** or **Camera off** as needed. Where supported, **Share screen** replaces the camera feed with your chosen screen or tab. Close private information first. Select **Stop sharing** to return to the camera.
4. **Leave visit** ends the current call for both people. They can rejoin from the calendar while the appointment is active. Cancelling, losing doctor verification or reaching the scheduled end also ends access. Close the browser tab if **Close window** is blocked.

| Appointment controls | Browser permission step |
| --- | --- |
| ![Confirmed booking with join, move and cancel actions](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/appointment-calendar.png) | ![Consent before enabling the camera and microphone](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/appointment-lobby.png) |

## What has been tested?

Two Chrome sessions exchanged generated audio and video tracks in all six languages. BayMax does not record visits. Participants can still capture content with other tools. Direct peer connections can expose network addresses to the other participant.

The packaged build targets a local API. Calls on separate networks may fail without a [TURN relay](https://webrtc.org/getting-started/turn-server). Sprint 21 verified a private test relay locally. A public HTTPS deployment, two physical phones and a privacy review are still needed before remote use. See [server configuration](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/README.md#scheduled-video-visits) and the [device checklist](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md#on-device-release-checks).

## GitHub exercise

Open [the appointment tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_appointments.py) and search for `test_concurrent_booking`. When two people select the same time, one request succeeds and one gets HTTP 409. Use **History** to find the change. In [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions), check the SQLite results and compare with the [local PostgreSQL results](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md). The concurrency test needs PostgreSQL and is skipped on SQLite. Never paste a room link, registration details or medical information into an issue.

[Written consultations](Sprint-19.md) · [Sprint tracker](Sprint-tracker.md) · [Project guide](Home.md)
