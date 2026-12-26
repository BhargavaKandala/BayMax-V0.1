# Product Requirements Document (PRD): Med-Societe — Stage 1 (MVP Foundation)

**Document Version:** 1.0 (AI-IDE Execution Ready)

**Target Timeline:** Stage 1 — Weeks 1 to 3 (Sprint 1 & Core Care-Circle Link)

**Product Ecosystem:** Dual-Role Mobile Application (Elder Companion Mode + Family Caretaker Mode) & Sync Backend

**Primary Objective:** Deliver an offline-first, vernacular, voice-guided medication reminder and family-linked adherence tracking system that works reliably on budget Android smartphones without continuous internet connectivity.

---

## 1. Product Overview & Stage 1 Scope

### 1.1 Problem Statement

Over 70 million elderly Indians manage daily chronic medications (hypertension, diabetes, cardiac, thyroid, post-recovery), yet ~55% miss or double-dose weekly due to English-only interfaces, small text, complex navigation, and unreliable home internet. Meanwhile, 67% of family caregivers live in different cities and rely on anxious phone calls to verify whether their parents took their medicines.

### 1.2 Stage 1 Core Goals (In-Scope)

Stage 1 builds the foundational care loop between an **Elder (60+)** and their **Family Caretaker (30–50)**:

1. **Frictionless Dual-Role Onboarding:** Phone OTP authentication supporting both **Self-Care Elder** setup and **Caretaker-Assisted ("Family Will Help")** setup across 6 Indian languages (English, Hindi, Telugu, Tamil, Bengali, Marathi).
2. **Offline-First Medication Scheduling & Reminders:** Local OS-level scheduled alarms and on-device Text-to-Speech (TTS) spoken reminders that trigger with zero internet connectivity.
3. **Zero-Typing 1-Tap Dose Logging:** Large, high-contrast action buttons (*"Yes, I Took It"* / *"Snooze 10 Min"*) that record timestamps offline in local SQLite and sync automatically when network connectivity returns.
4. **Family Care Circle Linking:** 6-digit invite code / SMS link pairing an Elder profile to one or more Caretaker accounts.
5. **Live Caretaker Status & 5-Minute Missed-Dose Escalation:** Real-time dashboard showing today's medication statuses (*Taken*, *Pending*, *Missed*) and automated push/SMS alerts to the Caretaker if a dose remains unlogged 5 minutes past schedule.



### 1.3 Strict Non-Goals (Deferred to Stages 2–4 — Do Not Build Yet)

To keep Stage 1 focused and shippable in 3 weeks, exclude the following from this build:

* Camera OCR prescription scanning and voice-to-text NLP pill logging (Stage 2)
* Lock-screen Medical ID QR widget (Stage 2)
* Accelerometer fall detection and 3-step SOS ambulance cascade (Stage 3)
* Vitals tracking (BP/glucose graphs) and Doctor Web Analytics Dashboard (Stage 4)
* Hospital EMR / ABDM integration, pharmacy e-commerce, and Bluetooth pill dispensers (Phase 2)



---

## 2. Target Personas & UX Guardrails

AI code generation for UI components **must** strictly enforce the following accessibility and cognitive-load rules:

| Design Dimension | Elder Companion Mode (Primary User: 60–80 yrs) | Caretaker Mode (Secondary User: 30–50 yrs) |
| --- | --- | --- |
| **Typography** | Minimum **20sp** body text; **24sp–28sp** headers and primary CTAs. Never use `<16sp` anywhere. | Standard accessible scale (**14sp–16sp** body, **20sp** headers). |
| **Color & Contrast** | WCAG AAA contrast ($\ge 7:1$). Off-white background (`#F8FAFC`), deep navy text (`#0F172A`), high-visibility emerald green (`#059669`) for "Taken", amber (`#D97706`) for "Snooze". | Clean clinical palette: Navy (`#0F2942`), Teal (`#0D9488`), semantic badges for Taken (Green), Pending (Slate), Missed (Red `#DC2626`). |
| **Touch Targets** | Minimum **64dp height** with **16dp spacing** between buttons to prevent accidental taps. | Minimum **48dp height** standard mobile touch targets. |
| **Screen Density** | Maximum **5 interactive elements** per screen (Miller's & Hick's Law). Single primary action per card. | Dense multi-medication overview with quick-action buttons (Call, Remind, Edit). |
| **Language & Audio** | Full UI localization + on-device TTS voice prompts in **English, Hindi, Telugu, Tamil, Bengali, Marathi**. | English + regional language toggle; displays Elder's preferred language. |

---

## 3. Recommended Tech Stack & Monorepo Structure

### 3.1 Stack Selection (Optimized for Offline Android + Fast AI Scaffolding)

* **Mobile App (Single Codebase for Elder & Caretaker Modes):** React Native (Expo SDK 52+) with **TypeScript**, **Expo Router** (file-based navigation), and **NativeWind** (Tailwind CSS for React Native).
* **Offline Local Database:** **Expo SQLite** (`expo-sqlite`) for local source-of-truth storage of medications, schedules, and dose logs.
* **Offline Alarms & Voice TTS:** `@notifee/react-native` (exact Android `AlarmManager` notifications that wake the device offline) + `expo-speech` (offline on-device multi-lingual Text-to-Speech).
* **Backend API:** **Python 3.11+ / FastAPI** with **SQLAlchemy (Async)** and **PostgreSQL 16** (or Supabase).
* **Authentication & Push:** Firebase Auth (Phone OTP) + Firebase Cloud Messaging (FCM) for Caretaker missed-dose alerts + Twilio/MSG91 abstraction interface for SMS invites.

### 3.2 Repository Directory Structure

```text
med-societe/
├── mobile/                          # Expo React Native App (Elder + Caretaker roles)
│   ├── app/
│   │   ├── (auth)/
│   │   │   ├── welcome.tsx          # Language picker (6 languages + TTS audio preview)
│   │   │   ├── role-select.tsx      # "I am an Elder" vs "Family Will Help (Caretaker)"
│   │   │   ├── phone-otp.tsx        # Phone number + 6-digit OTP verification
│   │   │   └── onboarding/
│   │   │       ├── step1-profile.tsx      # Name, Age, Gender (Progress 1 of 4)
│   │   │       ├── step2-conditions.tsx   # Multi-select chronic conditions + Skip
│   │   │       ├── step3-medications.tsx  # Add initial medicines + timings
│   │   │       └── step4-care-circle.tsx  # Add emergency contact + generate 6-digit invite code
│   │   ├── (elder)/
│   │   │   ├── home.tsx             # Today's Next/Active Pill Card + Giant 1-Tap Confirm
│   │   │   ├── all-meds.tsx         # Simple vertical list of today's schedule
│   │   │   └── settings.tsx         # Language, TTS Volume, Font Scale (Large/XL), Invite Code
│   │   └── (caretaker)/
│   │       ├── dashboard.tsx        # Linked Elder(s) Today Status + Adherence % + 1-Tap Call
│   │       ├── schedule-editor.tsx  # Add/Edit/Archive medications for linked Elder
│   │       └── alerts.tsx           # Missed-dose alert history & quiet hours config
│   ├── src/
│   │   ├── db/
│   │   │   ├── schema.ts            # Local SQLite table definitions
│   │   │   ├── repository.ts        # Offline CRUD operations
│   │   │   └── syncEngine.ts        # Background queue sync when NetInfo is online
│   │   ├── services/
│   │   │   ├── alarmScheduler.ts    # Exact local OS alarm scheduling & snooze logic
│   │   │   ├── voiceGuide.ts        # Multi-lingual TTS wrapper (hi-IN, te-IN, ta-IN, bn-IN, mr-IN, en-IN)
│   │   │   └── apiClient.ts         # Typed Axios/Fetch wrapper with JWT auth
│   │   ├── i18n/                    # JSON translation dictionaries for all 6 languages
│   │   └── theme/tokens.ts          # WCAG AAA color & typography tokens
├── backend/                         # FastAPI Backend Service
│   ├── app/
│   │   ├── main.py
│   │   ├── core/config.py           # Env vars, JWT, DB connection
│   │   ├── models/tables.py         # SQLAlchemy ORM models
│   │   ├── schemas/dto.py           # Pydantic v2 request/response schemas
│   │   ├── api/v1/
│   │   │   ├── auth.py              # OTP verify & JWT issue
│   │   │   ├── profiles.py          # Elder & Caretaker profile endpoints
│   │   │   ├── care_links.py        # Invite code generation & family linking
│   │   │   ├── medications.py       # Schedule CRUD & change audit log
│   │   │   └── sync.py              # Batch dose log sync & missed-dose escalation worker
│   │   └── workers/
│   │       └── escalation_check.py  # Periodic 1-min job checking >5m overdue doses
│   └── tests/                       # Pytest integration & edge-case tests
└── PRD.md                           # This specification

```

---

## 4. Functional Requirements & User Stories

### FR-1: Multilingual Onboarding & Caretaker-Assisted Setup (`MS-001`, `MS-011`)

* **F1.1 — Language Selection & Voice Preview:**
* Display 6 large cards in native scripts: **English**, **हिन्दी (Hindi)**, **తెలుగు (Telugu)**, **தமிழ் (Tamil)**, **বাংলা (Bengali)**, **मराठी (Marathi)**.
* Tapping any language immediately switches UI strings and plays a spoken TTS greeting in that language (e.g., *"నమస్కారం, మెడ్-సొసైటీకి స్వాగతం"*).


* **F1.2 — Role & Assisted Setup Mode:**
* User chooses **"I am setting up for Myself (Elder)"** or **"I am setting up for my Parent/Elder (Caretaker)"**.
* If Caretaker sets up on the Elder's phone, the wizard completes steps 1–4 and displays a *"Hand Phone to Elder"* confirmation screen with a 6-digit linking code for the Caretaker's own device.


* **F1.3 — Basic Profile & Health Conditions:**
* Capture `full_name`, `age`, `gender`, and `phone_number` (verified via 6-digit OTP) with clear `Step 1 of 4` progress bar.
* Multi-select chips for 10+ common chronic conditions (*High Blood Pressure, Diabetes, Heart Condition, Thyroid, Cholesterol, Arthritis, Asthma/COPD, Kidney Care, Post-Surgery Recovery, Other*) plus a prominent **Skip** button.



**Acceptance Criteria (Given-When-Then):**

* **Given** a first-time user opens the app, **When** they tap "తెలుగు (Telugu)", **Then** all on-screen labels update to Telugu within 200ms and on-device TTS speaks the welcome prompt in `te-IN`.
* **Given** a user is on the Health Conditions step, **When** they tap "Skip" without selecting any condition, **Then** the profile is saved with `conditions = []` and advances to Medication Entry without blocking errors.

---

### FR-2: Medication Schedule Entry & Management (`MS-002`, `MS-007`)

* **F2.1 — Add Medication Form:**
* Fields: `medication_name` (with local JSON autocomplete of 200+ common Indian chronic drugs like *Telma 40, Metformin 500mg, Ecosprin 75, Thyronorm 50mcg*), `dosage` (e.g., `1 Tablet`, `5 ml`), `food_instruction` (`Before Food`, `After Food`, `With Food`, `Anytime`), `frequency` (`Daily`, `Specific Days`), and 1–4 `reminder_times` (`HH:MM` 24-hour stored, 12-hour AM/PM displayed).


* **F2.2 — Edit & Soft-Delete with Audit Trail:**
* Both the Elder and a linked Caretaker with `can_edit = true` can edit dosage/timings or archive a medication.
* Every schedule mutation writes an entry to `schedule_audit_logs` and triggers a silent push sync to update local alarms on the Elder's device.



**Acceptance Criteria:**

* **Given** an Elder or Caretaker saves a new medication scheduled for `08:00` and `20:00` daily, **When** they tap "Save Medicine", **Then** the record is written immediately to local SQLite, exact OS alarms are registered for the next 7 days, and a background sync task is queued.

---

### FR-3: Offline Reminder Engine, TTS & 1-Tap Logging (`MS-002`)

* **F3.1 — Offline Exact Alarm & Spoken Voice Alert:**
* At the scheduled minute (even in Airplane Mode / zero network), `@notifee` triggers a high-priority full-screen/heads-up alarm with custom chime + `expo-speech` TTS reading: *"[Elder Name], it is 8:00 AM. Please take 1 tablet of Telma 40 after food."*


* **F3.2 — 1-Tap Confirmation & Bounded Snooze:**
* The Elder Home Screen displays the current/upcoming dose in a high-contrast card with two massive buttons:
1. **Green Button (`YES, I TOOK IT`):** Logs `status = 'TAKEN'`, records `taken_at` device UTC timestamp, plays gentle confirmation chime + spoken *"Thank you, recorded!"*, and cancels any pending snooze alarms for that dose.
2. **Amber Button (`SNOOZE 10 MIN`):** Reschedules local alarm for `+10 minutes`. Enforces a **maximum of 3 snoozes** per dose; after 3 snoozes, the button disables and marks the dose overdue.




* **F3.3 — Double-Dose Prevention Guard:**
* Once a dose slot is marked `TAKEN`, its card turns muted slate with a checkmark badge (`Taken at 8:04 AM`). Tapping it again shows a clear modal: *"You already took Telma 40 at 8:04 AM today"* to prevent accidental double-dosing.



**Acceptance Criteria:**

* **Given** the Elder's smartphone has Wi-Fi and mobile data turned completely off, **When** the system clock reaches `08:00`, **Then** the local alarm rings, TTS speaks the medicine name in the user's selected language, and tapping `YES, I TOOK IT` persists the log locally in `< 100ms`.
* **Given** the device regains internet connectivity 3 hours later, **When** `syncEngine` detects `isConnected === true`, **Then** all `sync_status = 'PENDING'` dose logs upload idempotently to `/api/v1/sync/dose-logs` without duplicating records.

---

### FR-4: Family Care Circle Linking & Missed-Dose Escalation (`MS-011`, `MS-003`, `MS-005`)

* **F4.1 — 6-Digit Care Circle Invite Code:**
* Each Elder profile has a unique, rotatable 6-character alphanumeric invite code (e.g., `MED-4829`) and a shareable SMS deep link.
* A Caretaker enters this code during onboarding (or via *"Add Parent/Elder"*) to link accounts. One Caretaker can link up to **5 Elder profiles**.


* **F4.2 — Live Caretaker Status Board:**
* Displays today's complete dose timeline for the selected Elder with color-coded status pills:
* **Green (`TAKEN`):** Shows exact timestamp (e.g., `Taken 8:04 AM`).
* **Blue/Grey (`PENDING`):** Upcoming scheduled time.
* **Red (`MISSED`):** Unlogged more than 5 minutes past scheduled time.


* Includes a persistent **1-Tap Call Elder** button (`tel:+91...`) and **Send Gentle Nudge** button (triggers an immediate voice/push chime on the Elder's phone).


* **F4.3 — Automated 5-Minute Missed-Dose Escalation:**
* A backend worker checks every 60 seconds for scheduled doses where `current_time > scheduled_time + 5 minutes` and no `TAKEN` or active `SNOOZED` log exists.
* Marks dose `MISSED` and dispatches an FCM high-priority push notification (and optional SMS fallback) to linked Caretakers: *"Alert: Amma has not logged her 8:00 AM Telma 40 dose (5 mins overdue). Tap to call."*
* Respects Caretaker quiet hours *only* if configured for non-urgent nudges, or allows a toggle for missed-dose alerts.



**Acceptance Criteria:**

* **Given** an Elder has a dose scheduled at `08:00` and has neither logged `TAKEN` nor tapped `SNOOZE` by `08:05`, **When** the escalation worker runs, **Then** the dose transitions to `MISSED` and the linked Caretaker receives a push notification within 60 seconds containing the medicine name, scheduled time, and a direct Call action.

---

## 5. Data Models & Offline Sync Architecture

### 5.1 Backend PostgreSQL Schema (`backend/app/models/tables.py`)

```sql
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone_number VARCHAR(15) UNIQUE NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('ELDER', 'CARETAKER')),
    preferred_language VARCHAR(10) NOT NULL DEFAULT 'en-IN',
    age INT,
    gender VARCHAR(20),
    health_conditions JSONB DEFAULT '[]'::jsonb,
    invite_code VARCHAR(10) UNIQUE,
    fcm_token TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE care_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    elder_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    caretaker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    relationship VARCHAR(40) NOT NULL, -- e.g., 'Son', 'Daughter', 'Spouse'
    can_edit_schedule BOOLEAN NOT NULL DEFAULT TRUE,
    notify_missed_dose BOOLEAN NOT NULL DEFAULT TRUE,
    quiet_hours_start TIME,
    quiet_hours_end TIME,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (elder_id, caretaker_id)
);

CREATE TABLE medications (
    id UUID PRIMARY KEY, -- Client-generated UUIDv4 for offline creation
    elder_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES users(id),
    name VARCHAR(150) NOT NULL,
    dosage VARCHAR(60) NOT NULL,
    food_instruction VARCHAR(30) DEFAULT 'AFTER_FOOD',
    frequency_type VARCHAR(20) NOT NULL DEFAULT 'DAILY', -- 'DAILY' | 'SPECIFIC_DAYS'
    days_of_week JSONB DEFAULT '[0,1,2,3,4,5,6]'::jsonb,
    reminder_times JSONB NOT NULL, -- e.g., ["08:00", "20:00"]
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    client_updated_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE dose_logs (
    id UUID PRIMARY KEY, -- Client-generated UUIDv4 for idempotent offline sync
    medication_id UUID NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
    elder_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scheduled_date DATE NOT NULL,
    scheduled_time TIME NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'TAKEN', 'SNOOZED', 'MISSED')),
    snooze_count INT NOT NULL DEFAULT 0,
    taken_at TIMESTAMPTZ,
    escalated_at TIMESTAMPTZ,
    client_updated_at TIMESTAMPTZ NOT NULL,
    UNIQUE (medication_id, scheduled_date, scheduled_time)
);

```

### 5.2 Offline-First Sync Rules (`mobile/src/db/syncEngine.ts`)

1. **Client-Generated UUIDs:** All `medications` and `dose_logs` rows created on mobile generate a UUIDv4 locally so inserts never fail offline.
2. **Sync Queue Column:** Local SQLite tables include `sync_status TEXT DEFAULT 'PENDING'` (`'PENDING'` | `'SYNCED'`).
3. **Last-Write-Wins via `client_updated_at`:** When syncing batch updates to `POST /api/v1/sync`, the server compares `incoming.client_updated_at > existing.client_updated_at` using `ON CONFLICT (medication_id, scheduled_date, scheduled_time) DO UPDATE` so retries are 100% idempotent.

---

## 6. REST API Specification (Stage 1 Endpoints)

All authenticated endpoints require `Authorization: Bearer <JWT>`.

| Method & Endpoint | Description | Request Body / Params | Response (`200 OK`) |
| --- | --- | --- | --- |
| `POST /api/v1/auth/verify-otp` | Verifies phone OTP and returns JWT + user profile status. | `{ "phone_number": "+919876543210", "otp": "123456" }` | `{ "access_token": "...", "is_new_user": true, "user": {...} }` |
| `POST /api/v1/profiles/setup` | Creates/updates Elder or Caretaker profile after onboarding. | `{ "role": "ELDER", "full_name": "Rama Rao", "age": 68, "preferred_language": "te-IN", "health_conditions": ["Hypertension"] }` | `{ "user": { "id": "...", "invite_code": "MED-4829", ... } }` |
| `POST /api/v1/care-links/join` | Links a Caretaker to an Elder via 6-digit invite code. | `{ "invite_code": "MED-4829", "relationship": "Son" }` | `{ "link_id": "...", "elder_profile": {...} }` |
| `GET /api/v1/elders/{elder_id}/today` | Returns today's scheduled doses & live status for Caretaker dashboard. | Path: `elder_id`, Query: `date=YYYY-MM-DD` | `{ "adherence_pct": 80, "doses": [ { "med_name": "Telma 40", "time": "08:00", "status": "TAKEN", "taken_at": "..." } ] }` |
| `POST /api/v1/sync/batch` | Idempotent offline sync for medications & dose logs. | `{ "medications": [...], "dose_logs": [...] }` | `{ "synced_medication_ids": [...], "synced_dose_log_ids": [...], "server_updates": {...} }` |
| `POST /api/v1/elders/{elder_id}/nudge` | Triggers an immediate voice/push reminder on Elder's phone. | `{ "medication_id": "...", "scheduled_time": "08:00" }` | `{ "status": "NUDGE_SENT" }` |

---

## 7. Non-Functional Requirements & Edge Cases

1. **Zero-Audio-Upload Privacy Guarantee:** On-device TTS (`expo-speech`) runs 100% locally. No microphone recording or audio transmission exists anywhere in Stage 1.
2. **Android Exact Alarm & Battery Optimization:** During onboarding, prompt the user once with a clear regional-language card explaining *"Allow Alarms & Reminders so medicines ring even when screen is locked"* (`SCHEDULE_EXACT_ALARM` / `USE_FULL_SCREEN_INTENT` on Android 12+).
3. **Midnight Rollover & Timezone Safety:** Local alarm scheduler generates concrete dose slots for `today` and `tomorrow` in the device's local timezone (`Asia/Kolkata`) and refreshes slots on app foreground or midnight background task.
4. **Low-End Device Performance:** Target `< 40 MB` APK size and smooth execution on Android 10+ devices with `3 GB RAM`.

---

## 8. AI IDE Execution Prompt Sequence (Copy-Paste to Start Building)

Feed these 4 sequential prompts into **Claude Code, OpenCode, or Cursor** alongside this PRD to generate Stage 1 cleanly without context overload:

* **Prompt 1 — Monorepo & Database Foundation:**
> *"Read `PRD.md`. Scaffold the `med-societe/` monorepo with `backend/` (FastAPI + SQLAlchemy async + PostgreSQL + Alembic + Pytest) and `mobile/` (Expo Router + TypeScript + NativeWind). Implement the exact database schema in Section 5.1, Pydantic DTOs, and the 6 REST endpoints in Section 6 including the idempotent `POST /api/v1/sync/batch` upsert logic. Write pytest unit tests verifying offline sync idempotency and care-link invite code joining."*


* **Prompt 2 — Accessibility Theme, i18n (6 Languages) & Offline SQLite Engine:**
> *"In `mobile/`, implement `src/theme/tokens.ts` enforcing WCAG AAA contrast and $\ge 20\text{sp}$ typography for Elder mode (Section 2). Create `src/i18n/` JSON translation files for English (`en-IN`), Hindi (`hi-IN`), Telugu (`te-IN`), Tamil (`ta-IN`), Bengali (`bn-IN`), and Marathi (`mr-IN`), plus `src/services/voiceGuide.ts` wrapping `expo-speech`. Implement `src/db/schema.ts`, `repository.ts`, and `syncEngine.ts` using `expo-sqlite` and `@react-native-community/netinfo`."*


* **Prompt 3 — Dual-Role Onboarding & Elder Home Screen:**
> *"Build the `(auth)` onboarding screens (`welcome.tsx` with live TTS voice preview on language tap, `role-select.tsx` supporting 'Family Will Help' assisted mode, `phone-otp.tsx`, and the 4-step profile/conditions/medications/invite-code wizard). Then build `(elder)/home.tsx` with giant 64dp+ 1-tap `YES, I TOOK IT` and `SNOOZE 10 MIN` (max 3 snoozes) buttons, double-dose prevention modal, and `src/services/alarmScheduler.ts` using `@notifee/react-native`."*


* **Prompt 4 — Caretaker Dashboard & 5-Minute Missed-Dose Escalation Worker:**
> *"Build `(caretaker)/dashboard.tsx` and `schedule-editor.tsx` showing linked Elders' real-time Taken/Pending/Missed dose statuses, adherence percentage, 1-tap Call Elder button, and Gentle Nudge trigger. On the backend, implement `app/workers/escalation_check.py` to detect doses overdue by $>5$ minutes, mark them `MISSED`, and dispatch FCM push notifications to linked Caretakers."*
