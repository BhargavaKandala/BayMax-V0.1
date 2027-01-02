# BayMax API

The BayMax API serves the elder and caretaker apps. It uses FastAPI, async SQLAlchemy and Alembic. The default database is an isolated SQLite file for development. PostgreSQL 16 is the deployment target.

## Local development on Windows

Run these commands from `backend` with Python 3.11 or later.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
$env:DEV_OTP='123456'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Use fictional data only. This code authenticates any valid Indian mobile number in the development database. Keep this process bound to loopback. The app uses the same six digits in `EXPO_PUBLIC_DEV_OTP`. No SMS or push notification leaves the machine in development mode. The app can hand invitations to the phone's SMS composer, where the sender decides whether to send them.

[Health check](http://127.0.0.1:8000/health) · [Interactive API documentation](http://127.0.0.1:8000/docs)

A fresh local database initializes automatically. The local signing key is generated in memory unless `JWT_SECRET` is set. Restarting the process with an ephemeral key requires another sign-in. Development verification is disabled by default and cannot be combined with Firebase or PostgreSQL. Keep local database files and secrets out of shared folders and cloud sync when using sensitive data.

## Test

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\ruff.exe check app tests alembic
.\.venv\Scripts\ruff.exe format --check app tests alembic
```

Tests use in-memory SQLite and synthetic records. Install `requirements-firebase.txt` alongside the development dependencies to include the provider adapter tests. Those tests replace the SDK network calls and never require account credentials.

### Test against PostgreSQL 16

Run `.\.venv\Scripts\python.exe verify_postgres.py "C:\Program Files\PostgreSQL\16\bin"` from this directory, substituting the location of the PostgreSQL 16 binaries. Use a non-administrator account. The runner creates a temporary cluster on a random loopback port. It generates a password, applies the Alembic migration, runs the API suite including competing writes and care links, then reverses and reapplies the migration. It shuts down and removes the temporary cluster. It never uses your deployment database.

Only the disposable test fixture enables the simulated code during these PostgreSQL checks. The application still rejects a development OTP in a PostgreSQL configuration.

## PostgreSQL and Firebase

Use a new environment with no `DEV_OTP` or `FIREBASE_AUTH_EMULATOR_HOST`. Set `DATABASE_URL` to a PostgreSQL asyncpg URL, supply a random `JWT_SECRET` of at least 32 characters, and set `FIREBASE_ENABLED=true` and `FIREBASE_PROJECT_ID=baymax-3a087`. Configure Application Default Credentials outside the repository. The Firebase project must match the Android app. Enable phone sign-in, Firebase Cloud Messaging, and permission to read user revocation status. See [Firebase setup](../FIREBASE.md).

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-firebase.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

The mobile Firebase SDK handles SMS verification. The API checks the Firebase ID token, revocation, phone provider, exact phone number and recent authentication before issuing a bearer token. `TOKEN_HOURS` defaults to 168. A phone number identifies one elder or caregiver profile. Doctor sessions use a separate token audience and expire after one hour. Signing in on a new device replaces the user's previous push token.

Use an HTTPS ingress for physical devices. Configure `CORS_ORIGINS` as a comma-separated list of approved web origins. Add shared rate limits at the ingress for multi-process deployments. The built-in limits are process-local. The API starts a minute worker by default. For multiple API processes, set `WORKER_ENABLED=false` on those processes and launch one separate `python -m app.workers.escalation_check` process with the same database and provider configuration.

## API behavior

All paths below are under `/api/v1`. Only phone verification is anonymous. The API documentation includes request and response schemas.

| Path | Behavior |
| --- | --- |
| `POST /auth/verify-otp` | Exchange a Firebase ID token or the configured local test code for a bearer token. Pass `doctor_view: true` to open only the doctor endpoints. |
| `GET /vitals`, `POST /vitals`, `DELETE /vitals/{reading_id}` | Elders can read their last 30 days and active grants, add a batch of 1–100 readings or remove one reading. |
| `GET /doctor/credential`, `POST /doctor/credential` | Read the viewer’s application or submit `full_name`, `council` and `registration`. To replace a pending application, include its UUID in `replaces`. DocTrace submissions require `allow_doctrace: true`. |
| `GET /doctor/credential/history` | Read the ten latest applications for the signed-in doctor, including status and the requested correction field. |
| `DELETE /doctor/credential/{id}` | Withdraw only the signed-in doctor's pending request. Stale or ineligible requests return 409. Operator decisions stay outside the mobile API. |
| `POST /doctor/code` | Issue a single-use code to a verified doctor for up to 15 minutes. |
| `GET /courses` | List the elder's time-limited schedules, synced dose counts, status and renewal history. |
| `POST /courses/{medication_id}/renewals` | Request 1–90 days from the verified prescriber for this item. |
| `GET /doctor/renewals` | Return the signed-in doctor's eligible pending requests. |
| `POST /doctor/renewals/{request_id}/decision` | Confirm a decline or an extension no longer than requested. |
| `DELETE /renewals/{request_id}` | The elder withdraws a pending request or unused approval. |
| `POST /renewals/{request_id}/apply` | Confirm dates and apply an approval once to the elder's reviewed schedule. |
| `GET /appointments/prescriptions` | List the elder's unremoved prescription records, newest first. |
| `POST /appointments/{slot_id}/prescription-reminder` | Import one approved line as a time-limited medication. |
| `POST /appointments/{slot_id}/pdf-access` | The elder grants or withdraws doctor download access for this visit with a boolean `allow`. |
| `GET /appointments/{slot_id}/consultation.pdf` | Download the signed-in elder’s shared consultation. |
| `GET /doctor/appointments/{slot_id}/consultation.pdf` | Download a permitted consultation as the original verified doctor. |
| `GET /appointments/reminders`, `GET /doctor/appointments/reminders` | Return upcoming booked times for this account, with server time, reminder, join and end times. |
| `GET /appointments/summaries` | Elder reads their own shared notes. |
| `GET /doctor/appointments/summaries` | Verified doctor retrieves recent connected visits and any notes shared with each recipient. |
| `POST /doctor/appointments/{id}/summary` | Finalize one reviewed summary after the call. |
| `DELETE /appointments/{id}/summary` | Elder clears the shared text for both participants. |
| `GET /appointments` | Elder’s appointments and verified doctors’ future openings. |
| `POST /doctor/appointments`, `GET /doctor/appointments` | Verified doctor publishes a time or reads their own calendar. |
| `POST /appointments/{id}/book` | Elder reserves or reschedules with explicit approval. |
| `DELETE /appointments/{id}`, `DELETE /doctor/appointments/{id}?booked=true` | Cancel as the elder or doctor. For an unbooked time the doctor sends `booked=false`. |
| `POST /appointments/{id}/ticket`, `POST /doctor/appointments/{id}/ticket` | Request a single-use handoff for the current participant. |
| `GET /video/room`, `POST /video/connect`, `POST /video/signal` | Browser page, ticket exchange and two-person WebRTC signaling. |
| `POST /consultations`, `GET /consultations` | Elder only. Submit a reviewed question or retrieve personal exchanges, including past replies. |
| `DELETE /consultations/{id}` | Elder only. Remove the exchange from both in-app views. |
| `GET /doctor/consultations` | Current doctor login only. Return active exchanges for the exact verified credential. |
| `POST /doctor/consultations/{id}/reply` | Current verified recipient only. Accept one reply of up to 1,600 characters. |
| `POST /doctor/preview` | Match the elder’s submitted phone and code. Review the returned doctor identity and send its `id` as `credential_id` with consent. |
| `POST /doctor/consent`, `DELETE /doctor/consent/{share_id}` | Elders can approve a matching phone and code with `approve: true` or revoke access. Choose `vital_kinds` and `access_days`. Optional `include_doses` and `allow_pdf` each default to false. |
| `GET /doctor/shares/{share_id}/report.pdf?days=7` | Download the approved PDF for 7 (default) or 30 India calendar days. The API checks PDF permission and current access before rendering and again before release. |
| `DELETE /doctor/consent/{share_id}/doses` | The elder can stop sharing recorded doses independently. Repeating the request creates no duplicate event. A new approval is required to restore this permission. |
| `DELETE /doctor/consent/{share_id}/pdf` | Elder-only. Switch off future PDF downloads without changing the existing expiry, dashboard or dose scope. Re-enabling requires new consent. |
| `GET /doctor/activity` | Elder-only history, newest first. If `more` is true, pass the last entry ID as `?before={id}` to read the next 20. |
| `GET /doctor/shares`, `GET /doctor/shares/{share_id}` | List names and expiry times or read the approved report for the viewer’s phone. Each request requires active consent. |
| `POST /profiles/setup`, `GET /profiles/me` | Create, update or read the signed-in user's profile. |
| `POST /profiles/device`, `POST /profiles/rotate-invite` | Register or clear the FCM token, or rotate a six-digit elder invite code. |
| `POST /care-links/join`, `GET /care-links` | Join via code and relationship, or list up to five linked elders. A repeated join returns the existing link. |
| `PATCH /care-links/{link_id}` | Change the caretaker's missed-dose setting and optional quiet hours. |
| `GET /care-links/caretakers`, `PATCH /care-links/{link_id}/permissions`, `DELETE /care-links/{link_id}` | An elder can review links, limit editing or revoke server access. Revocation also rotates the code. Previously downloaded records may remain on offline devices. |
| `POST /sync/batch` | Apply a batch atomically and return authorized schedules and recent dose logs. An empty body object pulls updates. |
| `GET /elders/{elder_id}/stock` | Read the active medicines, optional stock and recent refills for this elder. |
| `POST /elders/{elder_id}/stock/{medication_id}` | Set a count, compare pharmacy quotes, manage a shared refill plan, record a receipt or stop tracking. Requires the elder or a caregiver with schedule editing enabled. |
| `GET /elders/{elder_id}/interactions` | List matching ingredient pairs, unmatched entry count and catalog edition for this elder’s synced active medicines. Current elder or linked caregiver only. No external lookup. [Rules and audit](../mobile/src/data/INTERACTIONS.md). |
| `GET /elders/{elder_id}/schedule-history` | Page through synced changes, newest first. Optional `before` event UUID and `limit` (1–30, default 10). |
| `GET /elders/{elder_id}/today` | Show the current schedule with per-dose status and the percentage of all scheduled doses marked taken. Optional date parameter in YYYY-MM-DD format. |
| `POST /elders/{elder_id}/nudge` | Request a reminder for a dose on today's schedule. An accepted FCM request returns `NUDGE_SENT`. Pending requests return `NUDGE_QUEUED`. |
| `GET /alerts` | Return up to 100 recent missed-dose events for current care links. |
| `GET /care-links/{link_id}/weekly` | Return the current and last Monday–Sunday reports to the linked caregiver. Each includes daily and medicine counts, the previous comparable rate, and alert totals. |
| `GET /alert-history` | Page through SOS and missed-dose history. Choose `view=all`, `view=failures` or `view=followup`. Supply the previous page's `next` ID as `before`. The limit is 1–50, default 15. |
| `GET /alert-history/{event_id}/contact` | Check current access and obtain the elder's name and validated phone number for the dialer. |
| `PATCH /alert-history/{event_id}/callback` | Send `{"outcome":"REACHED"}` or `{"outcome":"NO_ANSWER"}` to record the latest caregiver report. Replaying the same value preserves its timestamp. |
| `GET /inbox`, `GET /inbox/{event_id}`, `POST /inbox/{event_id}/ack` | Retrieve the signed-in recipient's current notices or resolve a single push reference. Acknowledgements are idempotent. |
| `POST /sos`, `GET /sos` | Create or view current help requests. Only an elder can start one. Location is optional. |
| `POST /sos/{request_id}/seen`, `DELETE /sos/{request_id}` | A recipient acknowledges the request or the sender ends it. A displayed notification alone never marks it seen. |

### Offline timing and notifications

- SOS uses a ten-minute push job per linked recipient. It carries a link identifier so revocation followed by rejoining does not restore an old request. The worker removes expired jobs. Foreground views poll every five seconds. Opening the map is a separate user action.

- Times use Asia/Kolkata, 24-hour HH:MM values and Sunday as weekday 0. Client timestamps must include an offset. A medicine's first day starts at its creation minute. The timeline projects the current schedule onto the selected date.
- Each batch accepts up to 250 medicines and 1,500 dose logs. It includes all accessible schedules, including archives, and logs from the preceding seven days, today and any submitted dates. `elder_id` can narrow the scope.
- Schedule writes use the newest client timestamp and append a snapshot to `schedule_audit_logs`. Only the elder can log doses. A medicine, date and time identify one dose across retries. A confirmed dose is terminal, including confirmations that reach the server after an automatic missed-dose alert.
- A snooze lasts ten minutes and can occur three times. Without active snooze or confirmation, the worker flags an unlogged dose from five minutes after its scheduled time. The worker checks the previous 24 hours to cover midnight and short outages. Missed alerts are considered urgent, so the per-link missed-dose toggle controls them independently of quiet hours.
- Data-only Android FCM messages contain an opaque event ID. Authenticated retrieval supplies the current details to the intended recipient. The push queue expires nudges and missed alerts after ten minutes and schedule refresh requests after one hour. Failed requests retry once per worker pass. Accepted requests remain available for device acknowledgement without repeated pushes. A stale registration is cleared only if the stored token has not already changed.
- Both delivery paths recheck the current medicine, schedule, care link and dose before returning an alert or nudge. In local mode the active client polls every four seconds and clears stale notices on the next successful poll. Missed events remain in the caretaker's history after a late confirmation.
- If an elder is offline, the server can alert before receiving a local confirmation. Alerts indicate an absent log. They do not establish whether someone took a medicine. Confirm status before acting.

### Schedule history

Migration `0014` adds `medications.slot_starts`. Each entry maps a newly scheduled weekday and clock time such as `5/08:00` to a UTC minute since the Unix epoch. Sunday is zero. Unchanged slots keep their start minute. Original slots fall back to medicine creation. The server computes changes against the saved schedule. A first upload can include valid offline starts between creation and the last edit. The local preview upgrades existing rows at startup.

The [history screen](../docs/wiki/Sprint-17.md) reads the existing schedule audit log. Events show server receipt time, actor role, action, schedule and the prior visible version of that medicine. The caregiver link boundary is applied before comparing versions. Pass the returned `next` value as `before` for the next page. Revocation blocks further reads. Multiple unsynced edits can arrive as a single update. Archiving preserves dose logs and audit history.

### Medicine supply

Migration `0011` adds an optional stock record for each medicine. SQLite creates this table at startup. See [Sprint 13](../docs/wiki/Sprint-13.md) for the user flow. The signed-in elder and currently linked caregivers can read stock. Doctors receive no stock fields. A read-only care link cannot write.

Migration `0012` adds the last ten shared plans per counted medicine. Existing counts start with an empty `plans` list. SQLite updates existing preview databases at startup. Deploy the same `mobile/src/data/pharmacies.json` snapshot with the repository and restart the API after refreshing it. New plans require a valid listing in that file. If it is missing, a new plan returns 503. Existing plans can still be closed. No partner request is made.

Migration `0013` adds `quotes` with an empty list for existing stock. Quote edits use the same permissions, medicine lock and revision as other stock writes. An open refill plan permits price updates. A price edit leaves the plan, pill count and alert level unchanged. Renaming, changing dosage or archiving clears quotes. Doctors receive no price fields.

Read the list first. Include the returned medicine’s `schedule_at` and `stock.revision` as `revision` in every write. Send a null revision for an initial count. The following actions also require these fields.

| Action | Other inputs | Effect |
| --- | --- | --- |
| `COUNT` | `remaining` (0–9999), `per_dose` (1–99), `alert_days` (3–30, default 7) | Set the physical count, start a new counting period and retain the last ten refills. |
| `REFILL` | `added` (positive integer, total up to 9999) | Increase the count and record time, amount and total. |
| `QUOTE` | `pharmacy_id`, `quantity` (1–9999 pills), `paise` (1–99999999), `product` | Save or replace a pack quote. Use `PRESCRIBED` for the same medicine or `GENERIC` with `generic_name` (1–80 characters) for a separate option. |
| `REMOVE_QUOTE` | `quote_id` | Remove one quote from the shared list. |
| `PLAN` | `pharmacy_id` (directory feature ID), `quantity` (1–9999), optional `quote_id` | Start one `PLANNED` refill. With a quote, the listing and pack size must match today's prescribed product. Repeat by submitting a new plan with the previous fields. |
| `PLACED` | `plan_id` | Record that the family placed the order externally. |
| `READY` | `plan_id` | Optionally record that a placed order is ready. |
| `RECEIVE` | `plan_id`, `added` (1–9999, resulting total up to 9999) | Close a placed or ready plan as `RECEIVED` and record the actual quantity once in refill history. |
| `CANCEL` | `plan_id` | Close an open plan as `CANCELLED` without changing stock or contacting a shop. |
| `STOP` | None | Delete the stock record, refill history, plans and quotes, leaving dose logs and schedule intact. |

The [comparison screen](../docs/wiki/Sprint-16.md) uses up to 12 quotes per medicine. One quote per shop and product is retained. Matching generic labels ignore case and repeated spaces. Saving a replacement issues a new ID and stamps the server time and actor role. The server recalculates `today` on each read using Asia/Kolkata and checks it again before planning. `lowest` includes exact ties among two or more current prescribed quotes, using pack paise divided by pills as a rational number. Old quotes and generic options never qualify. The server accepts no client timestamp or ranking.

Each plan has a UUID, pharmacy ID, requested quantity, current status, optional received amount and events with server time and actor role. An open plan blocks `COUNT`, `REFILL`, `STOP` and a second `PLAN`. Doses still change the stock revision. A name or dosage change or archival clears plans to prevent repeating a previous prescription. See [Sprint 15](../docs/wiki/Sprint-15.md).

All quantities are whole numbers. A stale revision or schedule returns HTTP 409. Read the current record before deciding whether to retry. Editing the name, dosage or archiving pauses counting until a new physical count. Every newly accepted `TAKEN` slot after the last physical count decrements stock in the sync transaction. Duplicate confirmations, older offline entries and snoozes have no effect. Counts never fall below zero.

Coverage is the ceiling of seven times complete doses divided by weekly scheduled doses. Calculations use distinct selected weekdays and all daily reminder times. New or worsening low supply, three-day refill and insufficient supply states enqueue private notices. Only the latest relevant warning remains eligible. Before delivery the API checks the medication, notice identifier, original link and caregiver quiet hours. FCM sends only an opaque ID. A ten-minute delivery window is independent of the in-app warning, which persists while the condition holds. Stock events follow other inbox events so they do not displace urgent alerts.

### Course progress and renewals

Run `alembic upgrade head` for PostgreSQL revision `0020`. SQLite creates the new tables at startup. New imports save a private `course_origins` link to one visit line. Earlier courses remain visible without a link. No name matching is used to grant access. Deleting a summary cascades through its origins and renewal decisions, preserving independently scheduled reminders.

The tracker reconstructs slots from schedule audit versions, using the same logic as weekly reports. It counts only synced TAKEN records for slots due by the current time. Status is ACTIVE, ENDED after the inclusive end date, or ARCHIVED. Times use IST.

Send `version` from the medication's `client_updated_at`, requested `days` and `approve: true`. One live request per course is permitted. The verified original doctor has seven days to send `decision` (APPROVE or DECLINE) and `confirm: true`. Approval requires `days` and the reviewed `starts_on`, the later of today or the day after the previous period. Decline omits both. Decisions alone cannot change schedules.

To apply, send `approve: true`, the exact approved `through_date` and the `reviewed` version map used by prescription imports. The approval expires after seven days or at the end of its first approved day, whichever is earlier. The service checks the current credential, course version, active schedule, duplicate ingredients and future reminder availability. An active course keeps its ID. A restart receives a new ID to preserve the gap. Ordinary sync cannot change the end date. Renewal data stays outside caregiver sync.

### Prescription history and schedule imports

Migration `0019` adds the inclusive `medications.through_date` and the imported line indices on each visit plan. PostgreSQL requires `alembic upgrade head`. The SQLite preview upgrades on startup. Downgrading deactivates bounded schedules before dropping their dates.

Only the original elder can list or import prescriptions. The server checks the treating doctor's current standing before each import. Send `line` (zero-based), `approve: true`, `starts_on` (today in IST), `through_date` (1–90 calendar days including today), `days_of_week` (Sunday is 0), one to four distinct `reminder_times` in 24-hour HH:mm, `food_instruction` and `reviewed`. The latter maps every current, active medicine ID to its exact `client_updated_at` value. Use a fresh sync and present any changed schedule for review. A stale review, duplicate name or recognized ingredient, or a previously imported line returns 409. The server reads the original name, strength, dose and route. It rejects details that do not fit instead of truncating them.

Send `include_courses: true` to `POST /sync/batch` only from clients that enforce the end date. Older clients omit the flag and do not receive time-limited medicines. Schedule history and linked family access apply to the resulting item. The visit reference and private directions remain outside schedule sync. Editing times or archiving preserves the end date. Pill counts and orders exclude these entries.

The elder reminders endpoint includes `reviews` for unbooked follow-ups. Each contains an ID, suggested date, 9 AM IST reminder time and expiry at the next local midnight. Booking, removal and loss of active credentials suppress the suggestion. The doctor endpoint returns booked times only.

### Prescriptions, follow-ups and consultation downloads

Migration `0018` adds `visit_plans`. Upgrade PostgreSQL with `alembic upgrade head`. The SQLite preview creates missing tables on startup. Earlier summaries remain readable.

The doctor summary endpoint accepts optional `review_days` (integer 1–90 from the appointment date in India) and `prescription` (up to eight items). Each entry requires `name`, `strength` including the form, `dose`, `route`, `frequency` and `duration`. The `instructions` field is optional. A nonempty list requires both `approve_prescription` and `approve` set to true. The server rejects repeated names after case and whitespace normalization. A shared prescription is immutable. Use fictional data. The unsigned pilot neither validates doses nor changes a medicine schedule.

For a follow-up, send the original visit UUID as `follow_up_of` with `approve: true` to `POST /appointments/{slot_id}/book` for a later opening with the same doctor. Only the original elder can book it. A suggestion alone reserves nothing. Reschedule by passing `replaces` alone with confirmation. Cancellation releases the link. Erasure deletes the plan and leaves an existing booking in place.

The original doctor has no PDF access by default. The elder can allow a download during the seven-day window from first connection. Access requires a current credential and is checked again after rendering. Removing the summary or withdrawing consent cannot recall saved files. The server generates the unsigned PDF in memory. It omits phone numbers, vitals and reminders. Headings are English. Configure `REPORT_FONT` with a font covering the intended scripts. Unsupported text returns HTTP 422 and the in-app record remains readable.

### Visit reminders and summaries

Migration `0017` adds `visit_records`. Each browser sends `connected` after the peer connection succeeds. Confirmation by both seats in the same negotiated session saves a single first-connection timestamp. It does not prove the content, duration or clinical outcome of a consultation. Signaling descriptions stay out of the record. No audio or video is captured by the service.

After leaving, the currently verified doctor can submit `discussion` (1–1,600 characters), optional `follow_up` (up to 800) and explicit `approve: true` for seven days from the connection. Active, cancelled or unconfirmed visits cannot receive notes. A matching retry returns the saved note. A conflicting write returns 409. Sharing closes the visit and removes it from reminders. The elder keeps their copy until removal, which clears both text fields and retains a removal timestamp. The general calendar and reminders endpoints exclude summary text. No note is sent to caregivers, notification providers or the doctor registry.

The client syncs appointment timing on foreground, calendar changes and a 20-second interval while mounted. On Android, notification permission and available timestamp slots control local scheduling. Medication reminders take priority. A remote cancellation can leave an old device alert until the next sync. There is no background server push for calendar changes.

The [remote deployment guide](../deploy/README.md) includes a loopback HTTPS test, an independent Android API entry point, TURN routes over UDP and TLS, and example proxy settings. Use the existing preview for direct local tests.

### Scheduled video visits

Apply migration `0016` for PostgreSQL. The SQLite preview creates `appointments` on startup. Ship `backend/app/video` and `mobile/src/i18n` with the API. Run a single worker for this pilot. Restarting clears in-memory handoffs and sessions. Bookings are stored in the database.

A verified doctor publishes an offset-aware `starts_at` and `approve: true` for a whole minute within the next 14 days. Each free visit lasts 15 minutes and must fit the registration period. Booking requires `approve: true`. To move a booking, include its ID as `replaces` when booking a different time with that doctor. Locks protect both calendars. A failed move preserves the original time. A cancelled slot is retired. Publishing it again creates a new ID. Calendar views include the last seven days, with no scheduled deletion of appointment rows. Cancellation hides the patient name from the doctor.

Either participant can request a ticket from five minutes before the visit until the scheduled end. The browser removes the fragment immediately and sends the one-time ticket as a bearer credential to `connect` after the user agrees to media access. It expires in 90 seconds. A separate session token authenticates `signal`. The doctor sends the offer. The elder answers. The client polls for the other description and rechecks access. Leave, 30 seconds without a heartbeat, registration loss, cancellation or expiry ends the session. Clients close media on leaving or losing access. The API stores no recordings. Keep tokens, request bodies, session descriptions and network addresses out of logs.

Use loopback for the synthetic preview. For remote testing, serve both the app and API over HTTPS, rebuild against the test API and configure an approved [TURN relay](https://webrtc.org/getting-started/turn-server). Set `VIDEO_TURN_URL` (for example `turns:relay.example:5349`) and `VIDEO_TURN_SECRET` together on the server. Configure the matching [coturn shared secret](https://github.com/coturn/coturn/wiki/turnserver) on the relay. Keep it out of client builds and Git. The server generates time-limited credentials per join. With a relay configured the browser uses relay candidates only. With both settings absent, direct connections may reveal network addresses to the other participant and may fail across networks. No third-party relay ships with BayMax.

See the browser requirements for [camera and microphone](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) and [screen sharing](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia). The Android app hands the visit to the system browser. Use the [walkthrough](../docs/wiki/Sprint-20.md) to test both roles.

### Written consultations

Migration `0015` adds `consultations`. SQLite preview creates the table on startup. Apply Alembic migrations to PostgreSQL before updating the API.

An elder previews the doctor using `POST /doctor/preview`. The consultation request includes the same `phone`, eight-digit `code`, the verified `credential_id`, explicit `approve: true`, a nonblank `question` of up to 800 characters and an optional `medicines` list. Each of up to 50 entries carries a name, dose in `dosage` and a Boolean `proposed` flag. These are patient-entered snapshots. The service never adds other schedule data. The doctor sees the elder’s name and approved content.

The transaction consumes the single-use invitation without creating a vitals grant. The doctor’s dashboard gets a `pending_consultations` count when positive. Reading or replying requires current verification and access within seven days of submission, capped by credential expiry. A repeated identical reply is idempotent. A different second reply returns 409. An unanswered or completed exchange remains in the elder’s own history until removed. Removing it deletes both in-app copies. No message content is sent to notifications, DocTrace, DailyMed or the PDF renderer.

### Vitals and doctor consent

Migration `0003` creates `vitals` and `doctor_shares`. SQLite creates them on startup. The 30-day window limits queries. It does not purge older records. Each batch uses whole numbers and one row per elder, kind and timestamp. Omit `measured_at` for server time or supply a timestamp with its UTC offset. See the [units and CSV example](../docs/wiki/Sprint-5.md#import-or-export-csv).

For [new approvals](../docs/wiki/Sprint-12.md), send a nonempty `vital_kinds` array with distinct values from `BP`, `GLUCOSE` and `PULSE`. Send an integer `access_days` of 1, 3 or 7. The app starts with no measurements selected and one day. For existing clients, omitting these fields keeps the original defaults of all three measurements and seven days. The grant ends at the earlier of the selected deadline and the credential expiry. The dashboard and PDF queries filter by the stored selection, including for readings entered after approval.

Migration `0010` preserves earlier grants. Upgrade the server and clients together. Before reverting the API, run the downgrade with the services stopped. It revokes restricted grants so older code cannot broaden access.

A grant includes ongoing updates. Reapproval replaces that phone’s previous grant. Dose sharing reveals only medicine names and recorded times for taken doses within the same window. The API checks the exact credential, expiry, phone and elder authorization on every read. Migration `0004` retires phone-only grants and unused codes. A new review never restores old consent.

### Doctor access history

Migration `0007` adds the activity table with no synthetic backfill. Share approval, replacement, removal and changes to dose or PDF permissions are recorded in the same transaction as the change. The first successful dashboard read per share per India calendar day is recorded once, including automatic refreshes. A PDF event records the requested window after a fresh permission check under lock. Clients may cancel the save. Access logs cannot prove human viewing or successful file storage.

The last 30 days are visible only to the owning elder, including closed shares. The regular worker prunes older entries. Events reference the original share and contain no readings, medicines, file contents, names or phones. The API joins the corresponding doctor name, council, registration and shared scope when displaying history. A `DOSES_OFF` event marks withdrawal. Older events retain the original dose permission. A PDF prepared with doses is withheld if that permission is withdrawn during rendering. Automatic expiry and denied requests are omitted. Run the [walkthrough](../docs/wiki/Sprint-9.md) with fictional accounts.

### PDF reports

Upgrade backend dependencies before launching the service. Migration `0006` keeps all existing grants view-only. A new pairing with `allow_pdf: true` permits a dated copy. PDF generation runs in memory. The server sends a generic attachment name and `Cache-Control: no-store`. Only the elder and doctor names, shared observations, optional recorded doses and report timing appear. Downloads are limited to ten per doctor per minute. Saved PDFs remain after revocation.

Report labels are English. The Windows pilot uses Nirmala for Indian scripts. On other hosts set `REPORT_FONT` to the absolute path of an installed TrueType font with the needed glyphs. Unsupported scripts show a notice to check the original record.

### Automated registry checks

Apply migration `0014` before starting the API or worker on PostgreSQL. SQLite updates sharing permissions, corrections, registry fields, activity and pilot usage at startup. Choose a single source for **new** applications. Configure the API, worker and operator terminal consistently. Existing manual approvals keep their original review expiry. Review or revoke them separately when changing policy.

| Server configuration | Behavior |
| --- | --- |
| Neither setting | Manual checks with the operator tool below. |
| `DOCTOR_REGISTRY_FILE` | Absolute path to a trusted UTF-8 JSON export outside the repository. An exact record with a verified phone can qualify for automatic approval. |
| `DOCTRACE_API_KEY` | Server-only key for [DocTrace verification](https://doctrace.scangeni.us/). Only the council and registration number are sent. The response must match the applicant’s name, council and registration, show active status and clean standing with no orders, and include fresh provenance. Independent identity and phone confirmation is still required. |

DocTrace is an independent service. No live provider key is included. Confirm authorization, terms and lookup costs before enabling it. Keep the key out of mobile builds, logs and Git. The local OTP preview disables live lookup. The credential records the provider, outcome and timing. A separate lookup table holds an attempt ID, time, HTTP status and reported remaining quota. It contains no keys or practitioner identifiers.

**Application changes** — The response distinguishes `provider` for new applications from `registry` on the current record. Doctors may correct a pending application by submitting a fresh request with `replaces`. The server marks the old record `REPLACED` and creates the replacement in one transaction. Invalid replacements leave the original pending. The previous ID cannot receive approval. Withdrawal retains the original record and closes future checks. A request already sent may finish. A live DocTrace submission without explicit opt-in returns 409, including from older clients. Update mobile clients before enabling live checks.

**Pilot usage** — From the root, run `.\start-firebase.ps1 -Review @('usage')` after starting the updated pilot. For a standalone server, run `review_doctor.py usage` with its database settings. Neither command makes a provider lookup. The [Sprint 10 guide](../docs/wiki/Sprint-10.md) explains each field.

The API, scheduled worker and reviewer reserve attempts in the same database before calling DocTrace. The default `DOCTRACE_MAX_ATTEMPTS` is 100. Set it consistently to a smaller integer for a partly used key, or zero to pause calls. There is no automatic reset. The counter includes failed and interrupted reservations. It cannot account for other databases or external uses of the key. A zero reported balance also blocks new calls. The rolling one-minute limit is 60 reservations, and HTTP 429 pauses attempts for the rest of the one-minute window. Blocked requests produce `UNAVAILABLE` and cannot grant access. A new key alone does not clear the previous history. Confirm provider limits before any budget change.

For an export, use a restricted, read-only file supplied through a trusted channel. Replace it atomically. Its issuer must independently verify any `verified_phone` association. Omit that field when unknown. The API trusts the configured file and does not validate its issuer. Never accept an applicant-uploaded file here.

**Fictional local example** — From the repository root, start a separate test preview with the following PowerShell commands after stopping a previous preview. Only the synthetic preview uses `BAYMAX_PREVIEW_REGISTRY`.

```powershell
$dir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
$env:BAYMAX_PREVIEW_REGISTRY = Join-Path $dir.FullName 'doctor-registry.json'
$now = (Get-Date).ToUniversalTime()
$record = @{
  full_name = 'Sample Doctor'
  council = 'Demo Council'
  registration = 'DEMO-771'
  verified_phone = '+919000000077'
  active = $true
  clean = $true
  valid_until = $now.AddDays(30).ToString('o')
}
$json = @{as_of = $now.ToString('o'); records = @($record)} | ConvertTo-Json -Depth 4
[IO.File]::WriteAllText($env:BAYMAX_PREVIEW_REGISTRY, $json, [Text.UTF8Encoding]::new($false))
.\preview.ps1
```

In **Doctor access**, sign in with the fictional number above and the local code `123456`. Enter the same name, council and registration. The approval permits code creation only. The patient list stays empty until an elder approves sharing. The [dashboard walkthrough](../docs/wiki/Sprint-7.md) explains the two scopes.

**Windows pilot** — Follow [Sprint 8 setup](../docs/wiki/Sprint-8.md). From the repository root, the following commands use the same pilot database and encrypted key as the service. Keep the reviewer terminal private. Check the identity and phone independently before running the approval command. Substitute your reviewer ID, source and actual review deadline. Rechecking a registration consumes another lookup.

```powershell
.\start-firebase.ps1 -Review @('pending')
$id = Read-Host 'Application UUID'
$reviewer = Read-Host 'Reviewer identifier'
$source = Read-Host 'Source reference without identity documents'
$until = Read-Host 'Review deadline in ISO 8601 with UTC offset'
.\start-firebase.ps1 -Review @('approve',$id,'--reviewer',$reviewer,'--source',$source,'--until',$until,'--identity-checked')
```

**Rechecks** — The worker checks up to ten due applications per cycle, independently of reminders. The export interval is five minutes and the DocTrace interval is twelve hours. Pending applications are retried for seven days. To recheck one application, run `.\.venv\Scripts\python.exe review_doctor.py recheck <UUID>` from `backend` using the same database and source. For the preview, set `DOCTOR_REGISTRY_FILE` in the operator terminal to the same temporary file and use `DATABASE_URL=sqlite+aiosqlite:///./preview.db`.

- `BOUND` means a unique active, clean record matched the signed-in phone as well as the name, council and registration. Automatic reviews last at most 30 days. Each read also requires a current match and valid consent.
- `MATCH` requires independent identity and phone review. After that check, use the approval command below with `--identity-checked`, reviewer, source and deadline. The server checks registry freshness itself.
- `UNAVAILABLE` pauses registry-based access. Export snapshots and provider evidence expire after 24 hours or earlier at the export record’s validity deadline. A fresh successful check can restore access within the remaining review and consent periods. The elder can still remove a paused grant.
- `REVIEW` blocks a new approval and revokes an existing verified registration. Examples include conflicting details, duplicate records, a different verified phone or an adverse standing. Correct the record and recheck a pending application, or reject it. Revoked registrations require a new application and fresh consent.

### Review doctor applications

For a [correction request](../docs/wiki/Sprint-11.md), use the following commands from the repository root on the private Windows pilot. Use a private terminal. The commands display registration and contact details.

```powershell
.\start-firebase.ps1 -Review @('pending')
$id = Read-Host 'Pending application UUID'
$reviewer = Read-Host 'Reviewer identifier'
.\start-firebase.ps1 -Review @('correct',$id,'--reviewer',$reviewer,'--field','registration')
.\start-firebase.ps1 -Review @('corrections')
```

Choose one of `full_name`, `council` or `registration` for `--field`. The pending list excludes cases awaiting correction. The corrections list shows these separately. Both queues are oldest first. Only a pending application can be flagged. The app receives `correction_field` on its current pending application. The history labels this state `CORRECTION`. No reviewer notes are accepted.

A correction clears prior match evidence and blocks approval, background checks and operator rechecks on that submission. The applicant can withdraw or submit a replacement with a changed value and fresh DocTrace consent where applicable. Submission rejects unchanged values after case and whitespace normalization. An operator can still reject the old request. A downgrade from migration `0009` closes outstanding corrections as rejected so older workers cannot approve them.


The reviewer needs restricted access to the API host and its database. No doctor or caregiver account can approve an application. For manual reviews the operator records a reviewer, decision time, register reference and deadline.

1. Run from `backend` using the same database as the API. For the local preview only, set `$env:DATABASE_URL='sqlite+aiosqlite:///./preview.db'` in a separate terminal. The Firebase USB pilot uses `$env:DATABASE_URL="sqlite+aiosqlite:///$($env:LOCALAPPDATA.Replace('\','/'))/MedSociete/pilot/firebase-pilot.db"`. Keep preview and pilot databases separate.
2. Run `.\.venv\Scripts\python.exe review_doctor.py pending`. Treat the output as private. Compare the name, official council name, registration number and current standing against the [Indian Medical Register](https://nmc.org.in/information-desk/indian-medical-register) or issuing council. If the record is incomplete, verify directly with the council. Independently confirm the applicant’s identity and control of the sign-in phone using a trusted channel. A public registration number alone is insufficient.
3. Leave an uncertain application pending or use `reject`. Only after both checks succeed, record a reference and a deadline no later than the registration expiry or 365 days from now, whichever comes first. Use a review reference without identity documents. The example below is for a **fictional preview application only**.

```powershell
$python = '.\.venv\Scripts\python.exe'
$id = Read-Host 'Fictional pending application UUID'
$until = (Get-Date).ToUniversalTime().AddDays(10).ToString('o')
& $python review_doctor.py approve $id --reviewer demo-reviewer --source 'Fictional register' --until $until --identity-checked --register-checked
& $python review_doctor.py active
```

For an approval withdrawn later, use `& $python review_doctor.py revoke $id --reviewer demo-reviewer`. Use `reject` on a pending application. A new request needs its own review. Council and registration comparisons ignore case and normalize council spacing. Reviewers must check aliases and spelling variants. Recheck standing and phone ownership when information changes. This pilot still requires production access controls, retention planning and privacy review.

### Weekly reports

The API computes both periods from existing records in India time. Each scheduled dose counts once if due during the current link. Edits and archives use the schedule snapshots in effect at the time. The numerator counts matching `TAKEN` records by medicine, date and time. A late sync can change the result. A period with no due doses has a null rate.

The comparison uses the same elapsed time one week earlier and is omitted when the link lacks that earlier coverage. Alert counts use the current link and the alert creation time. Push and callback counts can overlap SOS and dose alerts. The dashboard fetches the report on focus, resume, refresh and once a minute while active. No report table or background email job is required.

### History and retention

Migration `0002` creates `alert_history`. The SQLite preview and USB pilot create and seed it on first upgrade. Existing missed-dose records from the last 30 days are imported only if they belong to the current link period. Active SOS jobs are matched by exact link ID. Historical receipts without a timestamp remain unconfirmed.

The API filters history to the last 30 days. The worker prunes older history rows. Deleting a link cascades to its history and prevents a later invitation from revealing old alerts. This retention window applies to the new table only. Dose logs and existing alert records follow their own lifecycle. The history row stores neither coordinates nor phone numbers. The list includes names and dose details and requires an authenticated caregiver.

Each eligible push attempt increments the count. A missing device has zero attempts at creation. A stale token or an unsuccessful send records a reason and time. The last failure remains discoverable after recovery. A callback result is independent of push status and SOS acknowledgement.

## Deployment limits

This is a development build. Validate Android delivery, production database behavior, hosting security, privacy, retention, backups and clinical safety before using real patient data. The authorized app reads phone numbers and medication names from the API. Obtain consent and configure notification visibility appropriately. Server SMS fallback is optional in the plan and is not enabled.
