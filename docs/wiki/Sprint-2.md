# Sprint 2 · Reminders, care circles and SOS

**Goal** — A linked contact can follow up when an elder misses a reminder or asks for help. The elder can tell whether a person responded.

The original Stage 1 requirements introduced the care circle. The Agile framework puts MS-103, MS-105 and MS-106 in Sprint 2. The three-second hold comes from feature F3.1 in the user stories.

| Story | Behavior to demonstrate | Evidence |
| --- | --- | --- |
| MS-103 · Caretaker link | Invite a second account, change permissions and remove its access. New alerts must stop for the removed account. | [API tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_api.py), [browser walkthrough](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/tests/browser.cjs) |
| MS-105 · Repeated reminders | After an unanswered Android reminder, schedule follow-ups at two and four minutes. A record or snooze changes the next alarm. The server checks for an absent record after five minutes. | [Alarm tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/tests/alarms.test.ts), [worker](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/app/workers/escalation_check.py) |
| MS-106 · SOS | A three-second hold requests help without location. A short tap opens the call and sharing options. Only current linked contacts can view a request and confirm they saw it. | [Mobile controls](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/src/Help.tsx), [API](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/app/api/v1/sos.py) |

## How to interpret an alert

- **Queued** means the API recorded a ten-minute request. It does not guarantee delivery.
- **Displayed** means a device acknowledged the notification. The backend handles that receipt separately.
- **Seen** means a linked contact explicitly marked the request as seen. It does not establish that help is on its way.
- **Unknown** means the device could not confirm the result. Use the call option. There is no automatic dispatch, automatic dialling or delayed offline send.

Optional location is a single foreground reading, rounded to four decimals. It is shared with the current linked recipients. Opening the map sends the coordinates to Google Maps. The FCM payload contains an opaque identifier. The app checks access when it retrieves the request. Ending a request removes active access. A recipient may already have seen the details.

A doctor can participate only as an invited care-circle contact with that role's access. A separate clinician account, automatic external SMS and an ambulance cascade are outside this pilot.

## Device sign-off

- [ ] On two authorized test phones, test manual and automatic phone verification and a failed code. Check the Firebase project, Android fingerprints and SMS region before any paid test.
- [ ] Verify one background push with the app closed normally. Confirm delivery from the notification tray before opening the app, because foreground sync can recover a missed push.
- [ ] Deny location and try the no-location path. Then opt in once and verify the map with test coordinates on the intended phone. Check removal and expiry.
- [ ] Test offline call access, a reboot, a snooze and an unrecorded dose. Confirm repeat alarms stop when the dose is recorded. Record timing on a low-memory device.

## Next sprint

Continue with [Sprint 3](Sprint-3.md) to inspect delivery failures and return a call from the alert history. Review consent, escalation preferences and retention before extending access to clinicians. Keep identifiers, screenshots of private data and verification codes out of issues and logs.
