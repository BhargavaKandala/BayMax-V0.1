# Sprint 3 · Alert history and caregiver callbacks

**MS-107** covers the caregiver’s response to an SOS. This build also keeps missed-dose alerts available after the elder records a dose. It uses the existing linked accounts, with no automatic calls, SMS fallback or emergency dispatch.

## Try it with two test accounts

1. Follow the [two-account walkthrough](https://github.com/BhargavaKandala/BayMax-V0.1/wiki#a-five-minute-walkthrough) through the first SOS. Use fictional data. The standalone offline demo cannot link accounts.
2. In the caregiver dashboard, tap the bell labelled **Alerts**. An active SOS still has a separate **Let them know I’ve seen this** action. End the request on the elder’s device and refresh the caregiver’s history.
3. Select **Push issues**. In the browser demo, there is no registered push device. The SOS can still show **Marked as seen** because the caregiver responded while the app was open.
4. Choose **Call back** to inspect the delivery attempts. On a test phone with an authorized number, **Open dialer** hands control to the system dialer. You decide whether to call. Skip this step for fictional numbers.
5. Simulate a missed call by choosing **No one answered**. Find that alert under **No answer**. Reopen it, choose **Spoke with them**, then check **All** for the updated result. Reload to confirm it persists.
6. For a dose alert, let a reminder pass without a record for five minutes and one worker interval. Record the dose late. The active warning clears and history shows **Dose recorded later**.

| Find a past alert | Check delivery and record the result |
| --- | --- |
| ![Sample SOS under Push issues](https://raw.githubusercontent.com/BhargavaKandala/BayMax-V0.1/main/docs/screens/history.png) | ![Sample callback screen with the dialer and two manual outcomes](https://raw.githubusercontent.com/BhargavaKandala/BayMax-V0.1/main/docs/screens/callback.png) |

## What the status means

| Status | What happened |
| --- | --- |
| Queued | The server created a notice. |
| Push not sent | The device was missing, its registration expired or a send attempt failed. A valid replacement registration can receive a retry while the notice is eligible. |
| Push accepted | The push provider accepted the request. Display remains unconfirmed. |
| Shown on device | A client reported display. A person may still have missed it. |
| Marked as seen | The linked caregiver explicitly acknowledged an SOS. |
| Expired or closed | The delivery window ended or the alert stopped before receipt. This leaves delivery uncertain. |

The worker retries eligible pushes about once a minute within the ten-minute window. **Push issues** includes recovered alerts so you can inspect the last problem. **No answer** includes only alerts whose latest manually recorded outcome was unsuccessful. Opening the dialer leaves that outcome unchanged.

## Privacy and limits

History shows the last 30 days in India time, six alerts per page. This pilot setting applies to alert history. It does not delete medical records. A removed link loses its history, including after a new invitation. The history response excludes phone numbers, locations and push tokens. The app requests the current number only when opening the dialer from history. Location stays in the separate, active SOS view.

No-cost testing uses the local preview, Firebase Auth emulator and simulated push transport. Background delivery and dialer behavior on physical phones still require a device check.

Continue to [Sprint 4](Sprint-4.md) to review alert totals and medication trends.

## GitHub exercise

Open [the API tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_history.py) and find the test for token replacement. Predict how the attempt count changes after the new registration. In [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), open **BayMax checks**, expand **verify**, and find the emulator result for callback permissions. Follow the [GitHub learning plan](https://github.com/BhargavaKandala/BayMax-V0.1/wiki/GitHub-learning-plan) to propose a change with fictional examples.
