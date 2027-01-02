# BayMax · Your personal healthcare companion

BayMax helps an elder remember medicines and keep family informed. Start with fictional data. The app can record an action while offline. An alert only says the server has no record yet. The family SOS feature requires a connection and a linked recipient. It cannot dispatch emergency services.

**[Sprint tracker](Sprint-tracker.md)** · 4 originally planned · 24 executed through Sprint 24 · [Download CSV](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/sprint-tracker.csv)

| Where to start | What you will do |
| --- | --- |
| [Sprint 24](Sprint-24.md) | Check a course, request a renewal and apply dates approved by the original doctor. |
| [Sprint 23](Sprint-23.md) | Find past prescriptions, approve a reminder schedule and check a suggested follow-up. |
| [Sprint 22](Sprint-22.md) | Review an unsigned pilot prescription, book a follow-up with the same doctor and control PDF downloads. |
| [Sprint 21](Sprint-21.md) | Check a reminder, join a relayed call and share or remove a doctor-written summary. |
| [Sprint 20](Sprint-20.md) | Offer a time, book or reschedule a visit and join a private video call. |
| [Sprint 19](Sprint-19.md) | Check 252 pairs and ask a verified doctor a private question with an optional medicine list. |
| [Sprint 18](Sprint-18.md) | Check selected drug interactions offline, read the source label and review synced warnings with a caregiver. |
| [Sprint 17](Sprint-17.md) | Review medicines before saving, check overlapping reminders and see which schedule changes synced. |
| [Sprint 16](Sprint-16.md) | Compare pharmacy quotes by price per pill, review generic options separately and plan one pack. |
| [Sprint 15](Sprint-15.md) | Share a refill plan with a caregiver, record what arrived and repeat a previous plan. |
| [Sprint 14](Sprint-14.md) | Find nearby pharmacies offline, filter for listed 24-hour service and review a number before opening the dialer. |
| [Sprint 13](Sprint-13.md) | Track pill counts, check low supply and record a refill with a linked caregiver. |
| [Sprint 12](Sprint-12.md) | Choose which vitals a doctor can see, set an access period and stop sharing doses. |
| [Sprint 11](Sprint-11.md) | Request a correction, replace a flagged submission and review private application history. |
| [Sprint 10](Sprint-10.md) | Correct a doctor application, withdraw it or check DocTrace pilot usage. |
| [Sprint 9](Sprint-9.md) | Check doctor access history and stop PDF downloads while keeping dashboard access. |
| [Sprint 8](Sprint-8.md) | Enable DocTrace on the pilot and save a PDF with elder permission. |
| [Sprint 7](Sprint-7.md) | Check doctor registrations automatically and review consent-based vital trends. |
| [Sprint 6](Sprint-6.md) | Read a Bluetooth meter, review doctor registration and check who can see vitals. |
| [Sprint 5](Sprint-5.md) | Track vitals, approve read-only doctor access and revoke it. |
| [Sprint 4](Sprint-4.md) | Compare weekly dose records, SOS requests and caregiver follow-up. |
| [Sprint 3](Sprint-3.md) | Review SOS and missed-dose alerts, inspect failed pushes and record a callback. |
| [Sprint 2](Sprint-2.md) | Walk through a care circle, a missed reminder and a request for help. |
| [GitHub learning plan](GitHub-learning-plan.md) | Use the ten tabs of this repository to develop one small improvement. |
| [First local run](https://github.com/BhargavaKandala/BayMax-V0.1#try-it-on-windows) | Run the preview on Windows and create two fictional profiles. |
| [Firebase pilot](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/FIREBASE.md) | Verify phone sign-in and notification delivery on Android. |
| [Test results](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md) | Separate automated coverage from tests that require two phones. |

## A five-minute walkthrough

1. Open [the preview](http://127.0.0.1:8082) after running `.\preview.ps1`. Use one browser window for an elder and one private window for a caretaker. Use sample names and different fictional Indian mobile numbers.
2. Add one fictional medicine and copy the elder's six-digit invite. The demo verification code is 123456. The invite is separate.
3. Join the care circle from the other window. Choose **Send gentle reminder** and check the elder window.
4. Tap the elder’s SOS button briefly to review the options. Choose **Send SOS without location**. On the caretaker dashboard, acknowledge it. Watch the elder’s status change, then end the request.
5. Open the caregiver’s **Alerts** bell. Choose **Push issues** and **Call back**. With fictional numbers, skip the dialer and simulate the result using **No one answered**. The [Sprint 3 guide](Sprint-3.md) shows how to finish the follow-up.
6. Return to the dashboard and open **Weekly report**. Select **This week** to see the SOS and callback totals. The [Sprint 4 guide](Sprint-4.md) explains the comparison.

Use the [source tree](https://github.com/BhargavaKandala/BayMax-V0.1) for the code. The guide is also kept in [docs/wiki](https://github.com/BhargavaKandala/BayMax-V0.1/tree/main/docs/wiki) so edits can go through review.
