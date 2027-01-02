# BayMax

Your personal healthcare companion app

BayMax pairs offline Android reminders with a family dashboard. The Expo app and FastAPI service support six languages. This repository continues the [original Med-Societe plan](PRD.md) and preserves the existing Android package ID.

[Wiki](https://github.com/BhargavaKandala/BayMax-V0.1/wiki) · [Sprint 24](https://github.com/BhargavaKandala/BayMax-V0.1/wiki/Sprint-24) · [Sprint tracker](docs/wiki/Sprint-tracker.md) · [Learn GitHub](https://github.com/BhargavaKandala/BayMax-V0.1/wiki/GitHub-learning-plan) · [Verification](CHECKS.md)

Follow the [first merged pull request](https://github.com/BhargavaKandala/BayMax-V0.1/pull/1) from its code diff to the [passing check on main](https://github.com/BhargavaKandala/BayMax-V0.1/actions/runs/52041919817). The learning plan includes a five-minute tour and a three-day exercise.

For an offline copy, open the [Wiki guide](docs/wiki/Home.md) in the source archive.

## Sprint 24 · Renewals and course progress

Open **Medicines → Course tracker** as the elder. Each card separates recorded confirmations, doses due so far and total scheduled doses. A course can end without all doses being recorded.

Use a newly imported fictional prescription for **Request renewal**. The original verified doctor can decline or approve up to the requested number of days. The elder reviews and applies the dates. This changes reminders only. These unsigned records cannot authorize treatment or dispensing. Earlier imports lack an exact prescription link and support tracking only.

[Walkthrough with screenshots](docs/wiki/Sprint-24.md) · [Download the 24-sprint tracker](docs/sprint-tracker.csv)

## Sprint 23 · Prescription history and reminders

Open **Medicines → Prescription history** as an elder. Search by medicine or doctor. For a fictional entry, choose **Set reminders**, enter the days and times, review the end date and approve. The app does not infer a schedule from clinical text. Linked caregivers can see the resulting schedule. Erasing a prescription keeps approved reminders until their end date or manual archiving.

Unbooked follow-ups appear on the home screen the day before and on the suggested date. Open **Visit summaries** to choose an available time. The Android reminder is scheduled for 9 AM IST on the suggested date when permissions and available slots permit.

[Walkthrough with screenshots](docs/wiki/Sprint-23.md)

## Sprint 22 · Prescriptions, follow-ups and consultation PDFs

After a connected video visit, open **Video appointments → Visit summaries**. A verified doctor can suggest a return date and review up to eight prescription items before sharing. The elder can book a time with the same doctor, save a PDF and decide whether the doctor may download a copy. Doctor downloads start off and require permission for each visit.

**Fictional data only.** These unsigned pilot prescriptions cannot authorize treatment or dispensing. BayMax does not validate doses or add these medicines to reminders. See the [telemedicine prescribing guidance](https://esanjeevani.mohfw.gov.in/assets/guidelines/Telemedicine_Practice_Guidelines.pdf#page=21) for background.

[Walkthrough with screenshots](docs/wiki/Sprint-22.md)

## Sprint 21 · Reminders, remote video and summaries

Ten minutes before a synced visit, look for **Upcoming visit** on the elder home screen or doctor dashboard. Android schedules a generic local alert when notification access and capacity allow. Reopen BayMax to sync a change made on another device.

After a connected call ends, open **Video appointments → Visit summaries**. The verified doctor can review and share one note with optional next steps. The elder can read it or erase the text for both accounts. BayMax does not record or transcribe the visit.

The [local HTTPS test](backend/check_relay.py) verified TURN media in both directions. The supplied builds still use loopback. Public hosting and physical-device testing remain open.

[Walkthrough](docs/wiki/Sprint-21.md) · [Deployment guide](deploy/README.md)

## Sprint 20 · Video appointments

Open **Video appointments** after signing in. Verified doctors can offer free 15-minute visits. Elders can choose an opening, review who will see their name, reschedule with the same doctor or cancel. Times use IST. Both people can join from five minutes before the start until the scheduled end.

The Android app opens the video room in the browser. Camera and microphone access starts after consent. The pilot supports mute, camera controls and screen sharing on compatible browsers. BayMax does not record visits. Use fictional profiles on the local preview. Cross-network deployment and physical phone checks are still open.

[Booking and video guide](docs/wiki/Sprint-20.md) · [Calendar](docs/screens/appointment-calendar.png)

## Sprint 19 · Written doctor consultations

In **Manage medicines**, open **Doctor consultations** or choose **Ask a doctor** on a warning. Check the doctor’s identity, write a question and choose any medicines to include. Approve the exact snapshot before sending. A fresh pairing code allows one question and one written reply, with up to seven days of doctor access. The elder can remove the exchange. This does not grant ongoing access to vitals or change a prescription. For urgent help, contact emergency services immediately.

The offline catalog now checks 252 selected pairs from 14 U.S. labels. It includes 167 ingredient names. Clinical review and India-specific coverage remain open.

[Consultation guide](docs/wiki/Sprint-19.md) · [Consent preview](docs/screens/consultation-review.png)

## Sprint 18 · Drug interaction warnings

In **Manage medicines**, adding or editing a medicine checks the active list offline. Warnings show the two names, potential effect, label guidance and a [DailyMed](https://dailymed.nlm.nih.gov/dailymed/about-dailymed.cfm) reference. A linked caregiver can review the synced list. Sprint 18 began with 125 selected pairs from ten U.S. labels. Missing warnings do not establish safety. The rules and translations need independent clinical review before patient use.

[Walkthrough](docs/wiki/Sprint-18.md) · [Warning screen](docs/screens/interaction-warning.png) · [Evidence and audit](mobile/src/data/INTERACTIONS.md)

## Sprint 17 · Review schedule edits

Open **Today’s schedule → Manage medicines** to review old and new details, compare shared reminder times and check the next scheduled time before confirming an edit. **Schedule history** lists synced additions, edits and archives. A linked caregiver can see events from their current link. The overlap check compares days and times only.

[Try the walkthrough](docs/wiki/Sprint-17.md) · [Review screen](docs/screens/schedule-review.png)

## Sprint 16 · Compare pharmacy prices

Open **Pill counts → Compare prices** for a counted medicine. Record pack sizes and prices in rupees from several pharmacies. BayMax highlights the lowest price per pill for the same medicine, including ties. Select a current quote to plan one pack. The app keeps pharmacist-suggested generic options separate and never substitutes a product.

[Compare three fictional prices](docs/wiki/Sprint-16.md) or [see the example](docs/screens/price-comparison.png). This covers the family price comparison in MS-023 F2.10. Prices come from the family. They drop out of the ranking at midnight in India until rechecked. Automated supplier price updates require a pharmacy feed, which is unavailable in this pilot.

## Sprint 15 · Shared refill plans

Open **Pill counts** and choose **Plan a refill** for a tracked medicine. Pick a pharmacy and enter the requested quantity. The elder and linked caregivers can see updates. Someone with editing access records the order, marks it ready and confirms how many pills arrived. Only the receipt increases the count. **Plan again** reuses the original pharmacy and quantity.

[Try a partial delivery with two test accounts](docs/wiki/Sprint-15.md) or [see the resulting history](docs/screens/refill-received.png). This covers family tracking for MS-023 F2.9. Orders and cancellations must be arranged separately with the pharmacy. BayMax has no partner ordering API or prescription transfer.

## Sprint 14 · Offline pharmacy locator

Open **Find a pharmacy** from the elder home screen, the family dashboard or a low supply warning. Search by name, area or PIN code. **Use my location once** shows pharmacies within 10 km of this device on a numbered distance map. You can filter by listed 24-hour service and phone availability. Review the shop's details before opening the dialer or Google Maps.

[Try the offline walkthrough](docs/wiki/Sprint-14.md) or [see the nearby view](docs/screens/pharmacy-nearby.png). Listings may be incomplete or outdated. Confirm current hours and availability with the shop. The bundled [India directory](mobile/src/data/PHARMACIES.md) uses © OpenStreetMap contributors under ODbL 1.0 with area labels from HOT/HDX and geoBoundaries.

## Sprint 13 · Pill counts and refill reminders

Open **Pill counts** from the elder home screen or caregiver dashboard. Enter the number of whole pills on hand and the number per dose. Each newly synced confirmation subtracts that amount once. Low supply starts at seven estimated days by default, with a refill reminder at three days. Linked caregivers with schedule editing enabled can record refills.

[Try the two-account walkthrough](docs/wiki/Sprint-13.md) or [see a refill example](docs/screens/refill-history.png). Counts need a connection. Dose logging still works offline. Estimates use the weekly schedule and synced records. Check the actual supply.

## Sprint 12 · Choose what a doctor can see

In **Vitals → Doctor sharing**, choose one or more vitals and allow access for 24 hours, 3 days or 7 days. New shares start with no vitals selected. Review the doctor’s identity and permissions before approving. Dose history and downloads are separate choices. **Stop sharing doses** keeps the selected vitals available.

[Try the walkthrough](docs/wiki/Sprint-12.md) or [see a report with two selected vitals](docs/screens/selected-vitals.png). Earlier shares retain their original expiry and permissions.

## Sprint 11 · Reviewer corrections and application history

Reviewers can flag a name, council or registration number. In **Doctor access**, correct the highlighted field and resubmit for a new review. Open **Application history** to see up to ten recent submissions. Approval and scheduled registry checks pause while a correction is outstanding.

[Try the walkthrough](docs/wiki/Sprint-11.md) or [see a fictional example](docs/screens/doctor-correction.png). The flow works in manual review, registry export and DocTrace modes.

## Sprint 10 · Doctor applications and DocTrace limits

In **Doctor access**, check the verification method, edit a pending application or withdraw it. Replacements require fresh permission for DocTrace lookups. A match still needs independent identity and phone checks. Live verification requires a provider-issued pilot key.

[View a fictional application](docs/screens/doctor-application.png) or [check pilot usage](docs/wiki/Sprint-10.md). The local limit covers submissions, scheduled checks and operator rechecks sharing one database.

## Sprint 9 · Doctor access history

In **Vitals**, open **Doctor sharing** and select **Doctor access history**. Each share shows its first dashboard access per India calendar day, each PDF issued and changes to sharing permissions. Select **Stop PDF downloads** to keep the dashboard available or **Remove access** to end sharing. Existing copies remain with the recipient.

[See the screen](docs/screens/doctor-activity.png) or [try the walkthrough](docs/wiki/Sprint-9.md). The elder-only history covers up to 30 days of events recorded after upgrade.

## Sprint 8 · Doctor PDF reports and DocTrace setup

Elders can allow PDF downloads when pairing a verified doctor. Downloads start off for new pairings. Doctors can save a 7- or 30-day report from the dashboard. Medicine names and times require separate permission. Revocation stops future downloads. Saved copies remain on the recipient's device.

[View a fictional PDF preview](docs/screens/doctor-pdf.png) or [set up the private pilot](docs/wiki/Sprint-8.md). Run `.\setup-doctrace.ps1 -CheckOnly` for a public health check. Live verification needs a provider-issued key and independent identity review.

## Sprint 7 · Registry checks and doctor analytics

Open **Doctor access** and select a patient who has granted access. Compare 7 or 30 days of readings, daily averages, days logged and optional dose counts. [View the dashboard](docs/screens/doctor-analytics.png) or [follow the walkthrough](docs/wiki/Sprint-7.md).

[Configure the registry](backend/README.md#automated-registry-checks) to check applications and refresh standing. A trusted export can automate approval when it includes an independently verified phone. The optional DocTrace lookup requires a server key and separate identity confirmation. Live lookups remain off in the preview. Existing manual reviews retain their deadlines.

## Sprint 6 · Bluetooth and doctor credentials

Sign in as an elder, choose a measurement under **Vitals**, then tap **Bluetooth**. Review one reading before saving. Android uses paired devices. Compatible browsers show a device picker. The [walkthrough](docs/wiki/Sprint-6.md) lists supported Bluetooth Low Energy profiles, units and limitations.

Doctors need verified registration before pairing. [Manual review](backend/README.md#review-doctor-applications) remains available when no registry is configured. The elder sees the reviewed name, council, registration number and expiry before granting access. Old phone-only grants and codes are retired on upgrade. Use fictional data only.

## Sprint 5 · Vitals and doctor access

Sign in as an elder and open **Vitals**. Record blood pressure, glucose and pulse, paste device readings from CSV, review the last 30 days or set personal ranges. [See the trend chart](docs/screens/vitals.png).

**Doctor sharing** requires a current registration review, a matching phone number, a one-time code and the elder’s explicit approval. Read-only access lasts up to seven days and can be revoked earlier. Dose history requires a separate choice. Check the recipient before approving.

Use fictional data and two online sessions for the [walkthrough](docs/wiki/Sprint-5.md). PostgreSQL requires [migration 0014](backend/README.md#postgresql-and-firebase). The local SQLite preview updates on startup.

## Sprint 4 · Weekly reports

Open **Weekly report** on a linked caregiver dashboard. Compare the current and previous weeks, daily records, medicine totals, missed-dose alerts, SOS requests and unanswered calls. The report counts only doses due during the current link. Late records update after sync. See the [walkthrough](docs/wiki/Sprint-4.md) and [sample report](docs/screens/weekly.png).

Reports appear automatically in the app and require a connection. No outbound email, paid service or new database migration is needed.

## Sprint 3 · Caregiver follow-up

Open the **Alerts** bell on a linked caregiver account. **All** shows the past 30 days of SOS and missed-dose alerts. **Push issues** keeps the most recent failure visible even after recovery. **No answer** lists callbacks still waiting for a conversation.

Select **Call back** to review attempts and open the system dialer. After the call, choose **Spoke with them** or **No one answered**. Outcomes are manual. The app never places a call automatically. **Settings** on the Alerts screen opens quiet hours and missed-dose preferences.

See the [walkthrough with screenshots](docs/wiki/Sprint-3.md). Run the [database upgrade](backend/README.md#postgresql-and-firebase) before starting the updated API on PostgreSQL. SQLite runs the local upgrade at startup.

## Sprint 2 · Reminders and SOS

- A pending Android dose gets follow-ups at two and four minutes. Recording or snoozing changes the next reminder. The existing five-minute missed-dose check continues on the server.
- In a linked elder account, hold **SOS** for three seconds to send a ten-minute help request without location. Tap once to review the call option or add a single location reading. A recipient can explicitly mark the request seen.
- The SOS path needs connectivity and an active care link. It does not call emergency services. Keep a direct call option available. The standalone demo has no linked contacts.


**Use fictional data only.** This is a development build. A recorded dose is a self-report. A missing record can also mean the phone is offline. An alert cannot establish whether someone took a medicine.

## Firebase pilot

Phone sign-in is enabled for India. The [USB pilot](FIREBASE.md) uses a separate API on the development PC. The browser preview and standalone demo use local sign-in. Real SMS and background delivery to a phone still need device testing.

For a no-cost check, run `.\test-firebase.ps1` after [installing its dependencies](FIREBASE.md#local-verification-without-sms). You can also open [BayMax checks](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), choose **Run workflow** on **main**, then expand **Test phone sign-in and simulated SOS push without SMS**. This exercise uses two fictional accounts and sends no messages.

## Try it on Android

1. Install the separate `BayMax-Stage1-arm64.apk` test package (35.63 MB) on a 64-bit ARM Android phone. The filename is unchanged for compatibility. It includes Sprint 24. The target devices run Android 10 or later. The test build uses a development signing key. See [verification results and checksum](CHECKS.md#android-test-package).
2. Choose a language, tap **Continue**, then **Try the offline demo**. This opens a local elder profile without a phone number, server or code. The demo schedule stays on that device.
3. Allow notifications and exact alarms. Tap **Add medicine**. Enter a fictional name and dose, choose a meal instruction, and set a reminder a few minutes ahead in India time. Saving returns you to the home screen to try snoozing and recording it. Speech depends on an installed offline voice for the selected language.
4. For family testing, sign out under **Settings** and use the [USB connection steps](mobile/README.md#connect-the-test-apk-to-the-local-preview). The normal sign-in options require the server. The demo and signed-in accounts have separate data.

## Try it on Windows

Run this from the project folder with Node 22.13+ or 24 and Python 3.11+ available.

```powershell
.\preview.ps1
```

Open [the local preview](http://127.0.0.1:8082). Use `-Rebuild` after changing mobile code. The script creates the Python environment and installs dependencies on first use. The packaged preview includes a compiled web bundle, so Node is needed only to rebuild or develop the app. The preview serves the web bundle and API on loopback, uses its own SQLite file, and accepts **123456** as a local test code. It does not contact a phone network. Close the terminal or press Ctrl+C to stop it.

For a short walkthrough, choose **Try the offline demo** after the language screen. For a linked family test, keep two separate tabs or windows open and follow the steps below.

1. Choose a language and select self-care or assisted setup. Use a fictional ten-digit mobile number beginning with 6–9. Enter the test code.
2. Enter a sample name, age and gender. Select conditions or skip. Add a fictional medicine, including dose, meal instruction, and a time. Use the current minute in India to test snoozing. Earlier times first appear on the next applicable day.
3. Enter a different fictional mobile number for the emergency contact. Copy the six-digit care circle code. Finish setup.
4. In a second browser window or private session choose the caretaker role. Use the second number and the same test code. Enter a name, invite code, and relationship.
5. Select **Send gentle reminder** in the family dashboard. Keep the elder view open for the incoming reminder. Record the sample dose, then refresh the family dashboard. For an escalation test, leave another dose unrecorded. The server checks every minute once the dose is five minutes late. A later confirmation clears the active alert and preserves its history.

The browser saves the session per tab and the offline queue in local storage. After the first online load, a service worker caches the interface for offline reloads. It excludes API responses. Keep the same tab open for a signed-in session. Browser reminders require the app to be open. The local build checks for family messages every four seconds while active. Live phone verification and background family push notifications require Firebase configuration.

## Develop

- [API setup, PostgreSQL migration, tests, worker and Firebase credentials](backend/README.md)
- [Android build and device checks](mobile/README.md)
- [Sprint verification checklist](CHECKS.md)

The mobile code uses Expo Router, TypeScript, NativeWind, SQLite, Notifee and Expo Speech. Medication and dose changes go through the local repository first. Under Android, a SQLite transaction records the action before network sync. Sync uses client-generated IDs and a unique medication, day and time. Caregiver access requires a care link. An elder can rotate an invite code, restrict editing, or revoke access.

Camera OCR, microphone input, automatic ambulance dispatch, continuous background Bluetooth monitoring and automatic pharmacy ordering remain outside this release. The specific six-language and ten-condition selectors take precedence over the general five-control guideline. The three-snooze limit, ten-minute interval, four-step wizard and six-digit numeric invite format follow the detailed requirements.

## Project layout

| Path | Contents |
| --- | --- |
| `mobile/app` | Language and role selection, authentication, setup, elder and caretaker routes |
| `mobile/src/db` | Dose calculations, SQLite storage, browser storage and sync |
| `mobile/src/services` | Voice, notifications, Firebase and API clients |
| `mobile/src/i18n` | English, Hindi, Telugu, Tamil, Bengali and Marathi |
| `backend/app` | API, models, validation, notification queue and escalation checks |
| `backend/alembic` | Versioned schema migrations |
| `backend/preview.py` | Local development server for the compiled browser app |
| `build-android.ps1`, `verify-apk.ps1` | Build and check the standalone ARM64 test package |
| `connect-android.ps1` | Connect the test app to the local preview over USB |
| `setup-firebase.ps1`, `start-firebase.ps1` | Configure and check Firebase, then run the isolated pilot API |

The published source omits compiled APKs, client configuration and local databases. No production credentials are included. Keep real records, signing keys and service accounts out of this folder, especially when it is synchronized by OneDrive.
