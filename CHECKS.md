# BayMax sprint verification

Use synthetic profiles for all development and device checks.

## Local build results

The API suite passed 127 tests on SQLite and 135 on PostgreSQL 16.16. Both ran 124 common tests. Three SQLite tests checked that upgrading a preview database twice preserves schedules, counts, refill history and open plans. Eleven PostgreSQL tests covered locking for simultaneous care links, duplicate writes, overlapping worker runs, concurrent first dashboard reads, contention for the final DocTrace attempt, competing approval and correction decisions, concurrent refills, simultaneous receipts, competing quote updates, concurrent written consultations, appointment conflicts and competing visit summaries. The PostgreSQL check upgraded a new database through revision 0017, reversed the migrations and reapplied them. All 55 mobile tests and the local mobile-to-API integration test passed. The Windows PostgreSQL run used Psycopg 3 because Windows Application Control blocked the asyncpg native extension.

Sprint 21 tested private ten-minute [reminders](docs/screens/visit-reminder.png), slot priority, rescheduling, cancellation, two-party connection confirmation and doctor access. The API rejected expired, unapproved, unrelated and conflicting summaries. The PostgreSQL race produced one accepted summary and one conflict. The Firebase emulator confirmed reminder access and empty summary lists before a call. Remote startup checks rejected a missing secure relay route and unsafe settings. Host and HTTPS middleware tests passed.

The [isolated HTTPS test](deploy/README.md#repeat-the-no-cost-check) used coturn 4.6.1 on loopback and two Chrome sessions. All six languages passed. Browser stats confirmed [relay candidates](docs/screens/visit-relay.png) and traffic in both directions. The doctor [reviewed a note](docs/screens/visit-preview.png) and the elder [read and removed it](docs/screens/visit-received.png). Direct calls also passed across all six languages. The vitals and family browser regressions passed. Test media was synthetic. Public hosting, TURN over TLS, physical phone notification timing and calls across mobile networks remain unverified.

Sprint 20 verified booking consent, doctor and elder overlap checks, rescheduling, cancellation, single-use tickets, role isolation, idle timeout, revoked or paused credentials and expiry. PostgreSQL returned one success and one conflict for two competing bookings and for two overlapping slot offers. Firebase emulator accounts booked a time, obtained a room ticket and cancelled. The existing Firebase SDK warning about `Message.token` remains.

With the preview running, run `node mobile/tests/appointments.cjs` from the repository root. Run sign-in-heavy suites separately to stay within the local login limit. Two Chrome sessions tested [slot selection](docs/screens/appointment-slots.png), [booking consent](docs/screens/appointment-booking.png), [rescheduling](docs/screens/appointment-calendar.png), [room entry](docs/screens/appointment-lobby.png), bidirectional WebRTC, mute, camera, screen sharing and teardown in all six languages. The test supplies synthetic audio, camera and screen tracks. Sprint 21 added a separate relay test. Live hardware, permission prompts and remote networks remain unverified.

Sprint 19 checked 252 unique pairs in both directions and rejected ambiguous combination names. The [source audit](mobile/src/data/INTERACTIONS.md) passed with the saved NLM XML for 14 labels. The current versions were cross-checked using DailyMed’s published label pages. Fresh XML requests timed out. These checks do not establish independent clinical validation.

With the preview running, `node mobile/tests/consultations.cjs` tested a [new warning](docs/screens/consultation-warning.png), [selection and explicit approval](docs/screens/consultation-review.png), [doctor response](docs/screens/consultation-reply.png) and removal using two fictional accounts in each of six languages at 360 pixels. The proposed medicine stayed unsaved. The unselected entry stayed out of the submitted list. API tests checked expiry, paused registration, revocation, isolation, retries and concurrent submissions. Firebase emulator accounts exchanged and removed a question without granting access to vitals. Physical phone testing remains open.

Sprint 18 verified 125 unique pairs against ten NLM DailyMed label records with `python mobile/scripts/verify_interactions.py`. The [audit](mobile/src/data/INTERACTIONS.md) passed both online and from downloaded XML. This verifies the source versions, section text and named partners. Clinical validation of the selection, summaries and translations remains open.

Mobile and API tests covered every pair in both orders, ambiguous names, repeated entries, archived medicines and access boundaries. Firebase emulator accounts returned the same pair for elder and caregiver. With the local preview running, `node mobile/tests/stock.cjs` exercised six languages at 360 pixels. An [offline warning](docs/screens/interaction-warning.png) appeared for different reminder times. Cancel discarded the draft. Acknowledgement preceded schedule confirmation. The read-only caregiver saw the synced pair in English. No automatic requests went to external sites during the interaction checks.

Sprint 17 tested schedule-history pagination, role labels, private fields, read-only links, revocation, pre-link versions, retries and first sync after offline editing. A newly added morning time produced no missed dose for the previous hours. Existing confirmations survived. The Firebase emulator verified a caregiver edit and the elder’s copy of its history. The mobile tests checked autocomplete, weekday overlaps, week rollover, stored confirmations and offline alarm scheduling.

With the local preview running, `node mobile/tests/stock.cjs` passed in six languages at 360 pixels, including [overlap review](docs/screens/schedule-overlap.png), [edit confirmation](docs/screens/schedule-review.png), archive cancellation, archiving and [history](docs/screens/schedule-history.png). The family browser regression and offline pharmacy checks passed. Both APKs passed package checks. Physical-device alarm delivery remains untested.

Sprint 16 verified per-pill ranking before rounding, ties, midnight rollover in India, quote replacement, the 12-quote limit, generic separation, stale selections, access revocation and prescription changes. Two conflicting PostgreSQL edits returned one success and one conflict. The Firebase emulator exercised three shared quotes and a one-pack refill without an extra notification. The server used the bundled directory. No vendor feed or real prices were used.

With the preview running, `node mobile/tests/stock.cjs` exercised the [comparison](docs/screens/price-comparison.png) and [caregiver view](docs/screens/price-review.png) with fictional prices. All six languages passed at 360 pixels, including adding three listings, rejecting fractional paise, changing a price, removing a generic option, starting a refill and cancelling without changing stock. The test detected no external requests in that flow. Physical Android testing remains open.

Sprint 15 checked plan transitions, malformed input, unknown pharmacy IDs, read-only and revoked links, stale changes, repeated receipts, ten-plan retention and a changed prescription. Simultaneous submissions for one receipt produced one success and one conflict on PostgreSQL. The Firebase emulator tested shared updates with a simulated send and no new notification for a plan. The existing Firebase SDK warning about `Message.token` remains.

With the preview running, `node mobile/tests/stock.cjs` passed in six languages at 360 pixels. One account planned 15 pills with 3 remaining. A caregiver reported the order, the elder's open screen refreshed, and receiving 10 raised the count to 13. Repeating and cancelling left it at 13. The test checked the fields sent to BayMax and saw no external web requests during the flow. No pharmacy integration or physical phone was used. See the [plan](docs/screens/refill-plan.png) and [receipt](docs/screens/refill-received.png).

Sprint 14 verified all 8,405 directory rows, unique feature IDs, coordinates, phone syntax, combined filters, manual search, distance ordering and overlapping map labels. Rebuilding from the two saved inputs reproduced the [published checksum](mobile/src/data/PHARMACIES.md#sprint-14-checksums). The directory is a snapshot. These tests do not validate business ownership, opening times or inventory.

With the local preview running, use `node mobile/tests/pharmacies.cjs` to repeat the six-language offline Chrome checks. The test simulates permission denial, an Indore location and a late result after closure. It checks that the search makes no API or external web request. It intercepts the map link and cancels before the dialer opens. The stock and family browser tests also passed. Both APKs contain the directory. The Android build uses bundle compression. Physical GPS, dialer handoff and startup on a device remain untested.

Sprint 13 covered pill counts on multiple medicines, custom thresholds, replayed dose slots, snoozes, late sync, insufficient stock, refills and recounts. Tests checked quiet hours, revoked links, read-only access, archived medicines, a dosage change and the priority of SOS over stock alerts. Two simultaneous PostgreSQL refill submissions with the same revision produced one save and one conflict.

Run `node mobile/tests/stock.cjs` with Chrome and the preview running. All six languages passed at 360 pixels. The two-account test recorded a fictional dose, rejected a stale caregiver edit and confirmed that the [low supply warning](docs/screens/pill-counts.png) cleared after a [refill](docs/screens/refill-history.png). The family browser regression also passed offline reload, dose sync, SOS and revocation. The local Firebase emulator verified the opaque alert ID, recipient checks and removal of a superseded alert with the network send simulated. Physical Android delivery remains untested.

Sprint 12 checked selected vital types, 24-hour, 3-day and 7-day expiry, shorter credential validity, replacement, invalid choices, and stopping dose sharing without removing access to vitals or PDFs. A withdrawal during PDF rendering blocked the file and produced no PDF event. A repeated SQLite upgrade preserved an existing grant. Rolling back closed a restricted grant and upgrading again kept it closed.

Chrome verified [selection](docs/screens/sharing-options.png), [review](docs/screens/sharing-review.png), cancellation and reset at 360 pixels in six languages with a simulated pairing response. The two-account preview test exercised real API approval, a dashboard refresh after dose withdrawal, PDF download and revocation. The Firebase emulator checked pulse-only access with a second reading excluded. The [fictional report](docs/screens/selected-vitals.png) was checked visually. The DocTrace public health endpoint responded. No live registration was submitted.

Sprint 11 checked each correction field, stale and invalid changes, withdrawal, a late provider response, scheduled recheck suppression, and privacy for the ten most recent applications. The local SQLite upgrade ran twice and preserved an existing application. The reviewer CLI moved that record between its pending and correction queues.

Chrome tested the [correction screen](docs/screens/doctor-correction.png) through replacement, review, [history](docs/screens/application-history.png), pairing and PDF download. A simulated DocTrace flow confirmed the correction and consent controls in all six languages at 360 pixels. The Firebase emulator checked application history isolation. Both Android packages passed bundle and permission checks. Physical-device testing remains open.

Sprint 10 verified application correction, cancellation and withdrawal, opt-in before sending data to DocTrace, and protection against late responses. Tests cover the local attempt ceiling, rolling minute limit, provider exhaustion, timeouts and invalid quota headers. A disposable encrypted key exercised the pilot usage command. No live registration was sent. A successful public health check cannot establish authenticated access.

Chrome exercised the [application screen](docs/screens/doctor-application.png) through review, pairing and PDF download. With the preview running, run `node mobile/tests/doctor-application.cjs` to check all six languages at 360 pixels using simulated DocTrace responses. The Firebase emulator also verified application correction and account isolation. Physical Android testing remains open.

Sprint 9 verified elder-only access history, same-day dashboard refreshes, India midnight rollover, tied timestamps across pages, consent renewal, 30-day cleanup and withdrawal of PDF permission during rendering. Chrome and the no-cost Firebase emulator confirmed that stopping PDF downloads preserves the dashboard until full revocation. A narrow-screen Chrome check used simulated events in all six languages at 360 pixels. See the [fictional history](docs/screens/doctor-activity.png).

Sprint 8 tests cover PDF permissions, dose exclusion, wrong viewers, expiry, paused verification, reapproval, revocation during rendering, calendar boundaries and page breaks. Chrome downloaded a 30-day report using fictional accounts. The Firebase emulator rejected a view-only download, allowed a replacement grant and rejected access after revocation. The one-page [example](docs/screens/doctor-pdf.png) and three-page test were visually checked.

The DocTrace public health check passed. A disposable key exercised Windows encryption and pilot reviewer loading. Mock HTTP 401, 403, 429 and 503 responses kept applications pending. Authenticated DocTrace verification still needs a provider key. The Android document picker needs a physical-device check.

Sprint 7 tests exercise a trusted fictional export, an intercepted DocTrace request, identity confirmation, duplicate and conflicting records, stale evidence, suspended access and adverse rechecks. Provider HTTP tests use a mock transport. No live registry account or data was used. The [operator guide](backend/README.md#automated-registry-checks) includes a local exercise.

The [doctor dashboard](docs/wiki/Sprint-7.md) tests cover the India midnight boundary, missing days, multiple readings per day and optional medicine totals. Chrome checked both periods and access removal at 390 and 820 pixels wide. A separate loopback session with an in-memory database verified automatic approval with a fictional phone match, no reports before consent and medicine counts after explicit sharing.

Sprint 6 verifies that registration review must precede code issuance and that expired or revoked credentials close reports and codes, even after a new application succeeds. The tests cover duplicate registrations, forged approvals, a mismatched credential, legacy grants and a review deadline shorter than seven days. A local SQLite upgrade was repeated to check that old codes and grants stayed disabled. The no-cost Firebase emulator verified pending and approved doctor access.

Three mobile tests exercise BLE packet parsing for pulse, glucose and pressure with malformed, unsupported, flagged and stale readings. The Chrome test simulated a Bluetooth device, confirmed cancellation and disconnect, rejected kPa, imported pulse and glucose, and exercised the reviewer CLI on the preview database. No physical meter, clinical registration or real patient record was used. Repeat these checks using the [Sprint 6 guide](docs/wiki/Sprint-6.md).

Sprint 5 tests cover per-elder isolation, invalid and duplicate batches, pairing-code reuse, mismatched phones, expiry, narrower consent and revocation. The Firebase emulator verified that an existing caregiver signing in as a viewer starts with no grants. Two isolated Chrome sessions exercised manual recording, device CSV import, range flags, CSV download, deletion, approval, a read-only report without doses, revocation and sign-out. Run `npm run test:vitals` in `mobile` with the local preview running.

Sprint 4 covers Monday rollover across New Year, partial weeks, quiet days, single-day schedules, edits, archives, duplicate confirmations, late sync, current-link boundaries and callback totals. The Firebase emulator verified the report using fictional accounts and a simulated push. The six-language Chrome check opened both week tabs at 360 × 740. A separate populated [sample report](docs/screens/weekly.png) showed 11 of 14 scheduled doses recorded, 79% compared with 71% previously, and one SOS.

Sprint 3 tests cover missing devices, failed sends, expired registrations, successful retries, acknowledgements, late dose entry, pagination, 30-day expiry, link revocation and rejoining. The emulator checked history and callback permissions with two fictional profiles. A mocked dialer checked the destination and rejected a revoked link, a changed session and a malformed number. No real call was placed.

Chrome checked the history and callback screens at 360 × 740 in all six languages. The browser walkthrough also recorded an unanswered call, then a conversation, and verified the result after reload. With the local preview running, use `npm run test:history` in `mobile` to repeat the localized test.

The [no-cost Firebase check](FIREBASE.md#local-verification-without-sms) signed in two fictional users through the Auth emulator and rejected incorrect codes, a mismatched number, a disabled account, a demo code and mixed proof. The two profiles linked and exchanged an SOS. The test intercepted the SDK send and verified a single message with an opaque event ID, recipient-only retrieval and separate display and human acknowledgements. Simulated Android interfaces covered automatic and manual sign-in, token refresh and stale tokens.

The signed Android pilot for `baymax-3a087` passed the project and certificate checks. The ARM64 APK is 37,265,943 bytes. Its SHA-256 is `04BEF6F44F458BD84886BB9D79EC75D41502EB322D0304D2AFCFA92FD0A72644`. Both APK bundles include the native Bluetooth module, connect permission, registry status, doctor analytics, PDF export, access history, consent preview, correction requests, application history, selected vital permissions, pill counts, offline pharmacy search, shared refill plans, price comparison, schedule history, drug interaction warnings, written consultations, video appointments, local visit reminders and visit summaries. Neither requests Bluetooth scan or advertising privileges.

The [Firebase pilot](FIREBASE.md) has phone sign-in enabled for India. Google accepted the pilot's Auth lookup and FCM validation requests through HTTP v1 and the Admin SDK. The private API rejected a demo code and an invalid token. No real SMS or external notification was sent.

The SOS API tests cover duplicate requests, invalid locations, link revocation, expiration, optional sharing and human acknowledgement. The browser test used separate elder and family sessions and verified that ending a request cleared the family view. The Android handler test checked the two-minute follow-up and a generic SOS notification without personal details.

Three mobile tests run the Android reminder handlers with simulated platform methods. They cover the switch from inexact to exact alarms after permission changes, snoozing a notification, repeated confirmation, suppression of obsolete speech, removing a schedule and isolating a different profile. A simulated USB device also exercised connection, reconnection, removal and conflicting port handling. These tests do not measure delivery on a locked device.

Chrome exercised all six languages, assisted onboarding, care-circle linking, foreground nudge delivery, offline reloads, snoozing, a confirmation, duplicate prevention, reconnection, schedule editing, quiet hours, session renewal and revocation. The offline demo created a schedule and recorded a dose across offline reloads without an API request. A separate Chrome test inserted an overdue fictional dose, waited for the real minute worker, verified the alert and call action, then confirmed that a late dose record cleared the active alert. No phone call was placed.

The demo was also tested at 360 by 740 pixels in each of the six languages. The test entered reminder times using Latin, Telugu, Tamil, Devanagari and Bengali numerals, then snoozed, confirmed and reloaded offline. The extracted source archive passed a separate check of the preview routes, 37 cached resources, anonymous inbox rejection and test login.

TypeScript, Python lint, the web export and Gradle's Android release build succeeded. Testing on a physical Android phone, live Firebase phone authentication and FCM delivery remain outstanding. The Firebase Admin SDK warns that registration-token addressing is deprecated. Check the provider adapter against the target Firebase project before rollout.

### Android test package

| Check | Verified result |
| --- | --- |
| File | `BayMax-Stage1-arm64.apk`, 35,607,266 bytes, below 40 MB |
| Application | `in.medsociete.companion`, version 0.1.0, ARM64 only, target SDK 36 |
| Signing | APK Signature Scheme v2 verified with one development signer |
| Contents | Hermes bundle, local demo, test endpoint, chime audio, offline speech filter and volume handling |
| Permissions | Notification, exact alarm and boot permissions present. Camera, microphone, overlay, external storage, direct calls and direct SMS permissions absent. |
| SHA-256 | `8559A9CF8028BA3DEDA89D669DBCD47B7CFC93231E5F83D09C979F5A4D1C6AC8` |

Run `.\verify-apk.ps1` from the project root with the separate APK beside it. A new build may have a different hash. The package has a development signing key, a fixed test code and a local HTTP endpoint. It is for testing with fictional data only.

| Requirement | Automated coverage | Further validation |
| --- | --- | --- |
| FR-1. Language and onboarding | Dictionary and placeholder parity, assisted setup, conditions skipped, OTP exchange, authorized profile setup | Native speaker review, offline voice packs and TalkBack in every language |
| FR-2. Schedule management | Autocomplete vocabulary, day filtering, date rollover, edits, archive propagation, audit events and care-link permissions | Compare actual alarm times with the selected schedule across device reboot and time changes |
| FR-3. Reminders and logging | SQLite persistence, transaction retries, limits on 10-minute snoozes, double logging, offline queue, reconnect and confirmation replay | Verify airplane mode with a locked phone and measure log latency on a 3 GB Android device |
| FR-4. Family supervision | Invite joining, isolation, five-profile limit, adherence, quiet hours, five-minute escalation, notification queue and FCM adapter with mocked delivery | Live Firebase SMS login and push delivery to separate devices, including the call action |

## Automated checks

From `backend`, use `requirements-dev.txt` and `requirements-firebase.txt` for the full test set. Run `.\.venv\Scripts\python.exe -m pytest -q`. SQLite skips eleven PostgreSQL concurrency tests. Run [the disposable PostgreSQL check](backend/README.md#test-against-postgresql-16) for the full set.

From `mobile`, run `npm run typecheck`, `npm test`, and `npm run test:api`. With the local preview running and Chrome installed, run `npm run test:browser`, `npm run test:languages` and `npm run test:escalation`. The browser checks exercise both roles against the actual local API, simulate network loss and an expired session, and verify missed-dose handling. They do not send an SMS, call a person, or contact Firebase.

## On-device release checks

1. On two test phones, enable notifications, alarms and offline speech packs. Confirm language changes affect both labels and speech. Verify the Android manifest excludes microphone and camera access.
2. Create a daily reminder at least two minutes ahead and one on a specific weekday. Disconnect the elder phone, lock it and wait for the reminder. Confirm the medicine, dose, meal instruction and time match the exact sample input.
3. Try a snooze, close the app, and verify the next alarm ten minutes later. Repeat up to three times. Confirm a fourth snooze is blocked. Confirm the taken action records once and suppresses further reminders for the slot.
4. Reconnect, then confirm one record is visible on the associated caretaker's dashboard after sync. Repeat while the caretaker has editing disabled. Check that unrelated accounts cannot access the schedule.
5. Keep another test dose unconfirmed while both devices are connected. Verify an alert appears within one worker interval after five minutes, tap the call action and cancel in the dialer. Test with missed-dose notifications disabled. An offline confirmation can arrive after a server alert.
6. Change the schedule from the caretaker phone. Verify the elder receives new alarms and obsolete alarms are cancelled. Repeat after a reboot and across midnight in India.
7. Test doctor sharing with fictional profiles on separate devices. Verify the recipient number, reject an incorrect code, enable and remove dose access, then revoke while the viewer has the report open. Check the Android CSV share sheet without sending anything.
8. On a physical phone and compatible test meters, check denied permission, timeout, disconnect, reconnection, timestamps, units, repeated records and cancellation. Compare each preview with the meter. Verify that revoking a registration closes an open report.
9. On two test phones, book and move a visit. Deny browser camera access, retry and verify sound and video both ways. Check mute, leave, rejoin, expiry and cancellation. Confirm the camera and microphone indicators turn off. Repeat across Wi-Fi and mobile data with an approved relay and HTTPS test API.
10. Book a visit at least 15 minutes ahead. Confirm a single generic reminder on each locked phone. Test denied permissions, missed sync, cancellation and a reschedule. Check that medication alarms still fire. After a connected visit, share a fictional note and remove it from both accounts.
11. Measure release APK size, battery use, large text, screen reader order, and foreground and background timing. Verify behavior when notification permission or exact-alarm permission is denied.

Do not use the local test code or sample database in a deployed environment. Deployment still requires HTTPS, secrets management, live database and notification tests, consent and retention review, and an operational plan for failed or delayed alerts.
