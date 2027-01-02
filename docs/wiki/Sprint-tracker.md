# BayMax sprint tracker

**24 development sprints executed through Sprint 24.** The original Med Societe Agile Framework outlined four sprints. Work continued with twenty more iterations. The two counts overlap. The backlog contains additional features without assigned sprint numbers.

[Download the tracker as CSV](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/sprint-tracker.csv) · [Build and test results](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md) · [Sprint 24 guide](Sprint-24.md)

## Original plan and actual delivery

| Original sprint | Planned work | Where it landed |
| --- | --- | --- |
| 1 | MS-101, MS-102, basic MS-104. Install, login and medicine entry. | Sprint 1 delivered the app foundation. Sprint 17 expanded medicine editing. Public release is still open. |
| 2 | MS-103, MS-105, MS-106. Caregiver links, reminders and SOS. | Sprint 2 delivered the core flows. Sprints 3 and 4 added follow-up and reports. |
| 3 | MS-107, MS-108, MS-109. Caregiver alerts, doctor sharing and vitals. | Sprint 3 delivered alerts. Sprints 5–12 added vitals, credentials and sharing controls. |
| 4 | MS-110 and refinements. Reporting, compliance, testing and polish. | Sprint 4 introduced reporting. Later iterations expanded consent, audit history and tests. Formal compliance assessment, launch and feedback collection remain open. |

## Execution log

Each row records an implemented development iteration. The first repository import contains Sprints 1 and 2 together. Execution counts include pilot features with the limits below. This tracker makes no claim of clinical validation or production readiness.

| Sprint | Delivered | Pilot limits and notes | Evidence |
| --- | --- | --- | --- |
| [1 · Foundation and onboarding](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/PRD.md) | Profile setup, medicine entry, local reminders and offline sync. | Public store release and physical-device sign-off remain open. | [ffdfcf8](https://github.com/BhargavaKandala/BayMax-V0.1/commit/ffdfcf8) |
| [2 · Care circle and SOS](Sprint-2.md) | Family invites, missed-dose escalation and SOS acknowledgement. | Firebase Spark tests use emulated phone sign-in and simulated delivery. | [ffdfcf8](https://github.com/BhargavaKandala/BayMax-V0.1/commit/ffdfcf8) |
| [3 · Alert follow-up](Sprint-3.md) | Alert history, failed pushes and caregiver callbacks. | A person places the call. | [a53eeee](https://github.com/BhargavaKandala/BayMax-V0.1/commit/a53eeee) |
| [4 · Weekly caregiver reports](Sprint-4.md) | Dose trends, weekly comparisons and alert totals. | Scoped to the current care link. | [87069e5](https://github.com/BhargavaKandala/BayMax-V0.1/commit/87069e5) |
| [5 · Vitals and doctor access](Sprint-5.md) | Record readings and grant or revoke time-limited access. | Elder consent required. | [150b3ef](https://github.com/BhargavaKandala/BayMax-V0.1/commit/150b3ef) |
| [6 · Bluetooth and credential review](Sprint-6.md) | Import meter readings and review doctor registrations. | Physical meter testing remains open. | [3b4f497](https://github.com/BhargavaKandala/BayMax-V0.1/commit/3b4f497) |
| [7 · Registry checks and analytics](Sprint-7.md) | Registration matching and a consent-based doctor dashboard. | Live registry access still needs credentials. | [dacc5ab](https://github.com/BhargavaKandala/BayMax-V0.1/commit/dacc5ab) |
| [8 · DocTrace adapter and PDF export](Sprint-8.md) | Pilot setup and permission-controlled doctor reports. | Authenticated DocTrace checks pending. | [ea120f7](https://github.com/BhargavaKandala/BayMax-V0.1/commit/ea120f7) |
| [9 · Doctor access history](Sprint-9.md) | Review access events and withdraw PDF permission separately. | Previously saved files remain with their recipients. | [93a927f](https://github.com/BhargavaKandala/BayMax-V0.1/commit/93a927f) |
| [10 · Doctor application controls](Sprint-10.md) | Correct or withdraw applications, record consent and enforce pilot limits. | No live registration sent. | [603b4cd](https://github.com/BhargavaKandala/BayMax-V0.1/commit/603b4cd) |
| [11 · Correction requests](Sprint-11.md) | Reviewer feedback, resubmission and private application history. | Provider access remains pending. | [00020b5](https://github.com/BhargavaKandala/BayMax-V0.1/commit/00020b5) |
| [12 · Selective sharing](Sprint-12.md) | Choose vital types, expiry and dose-sharing permissions. | Read access remains time limited. | [174ec74](https://github.com/BhargavaKandala/BayMax-V0.1/commit/174ec74) |
| [13 · Pill inventory](Sprint-13.md) | Count pills, flag low supply and record refills. | Counts depend on physical checks and synced logs. | [f0b05cf](https://github.com/BhargavaKandala/BayMax-V0.1/commit/f0b05cf) |
| [14 · Pharmacy finder](Sprint-14.md) | Search the offline India directory, filter listings and view nearby results. | Directory information may change. | [0fbc06a](https://github.com/BhargavaKandala/BayMax-V0.1/commit/0fbc06a) |
| [15 · Shared refill plans](Sprint-15.md) | Track orders, repeat plans and record actual deliveries once. | Families arrange orders directly. | [46ca4f6](https://github.com/BhargavaKandala/BayMax-V0.1/commit/46ca4f6) |
| [16 · Price comparison](Sprint-16.md) | Compare per-pill prices and plan a pack from a current quote. | Family-entered quotes need daily rechecking. | [2a02dcb](https://github.com/BhargavaKandala/BayMax-V0.1/commit/2a02dcb) |
| [17 · Schedule review and history](Sprint-17.md) | Review changes, flag shared reminder times and inspect synced versions. | Archive preserves recorded doses. Overlap checks compare times only. | [9c00ed6](https://github.com/BhargavaKandala/BayMax-V0.1/commit/9c00ed6) |
| [18 · Drug interaction warnings](Sprint-18.md) | Review 125 selected pairs offline with label references and share synced warnings with a caregiver. | Ten U.S. labels. Clinical review and local coverage remain open. | [84a2787](https://github.com/BhargavaKandala/BayMax-V0.1/commit/84a2787) |
| [19 · Expanded warnings and doctor consultations](Sprint-19.md) | Check 252 selected pairs and exchange a private question and reply with a verified doctor. | Written consultations only. Clinical validation and physical device tests remain open. | [418f9ca](https://github.com/BhargavaKandala/BayMax-V0.1/commit/418f9ca) |
| [20 · Video consultations and appointment booking](Sprint-20.md) | Publish free slots, book, reschedule, cancel and join a two-person video visit. | Local browser pilot. Relay and physical phone tests remain open. | [f98d0cc](https://github.com/BhargavaKandala/BayMax-V0.1/commit/f98d0cc) |
| [21 · Appointment reminders, remote video and visit summaries](Sprint-21.md) | Show ten-minute reminders, relay two-way video and share doctor-written summaries. | Local HTTPS and TURN tests only. Hosted service and physical devices remain open. | [ad21ab6](https://github.com/BhargavaKandala/BayMax-V0.1/commit/ad21ab6) |
| [22 · Digital prescriptions, follow-ups and consultation PDFs](Sprint-22.md) | Review pilot prescriptions, book a return visit and control doctor PDF downloads. | Unsigned pilot records only. No dispensing or automatic schedule changes. | [578d823](https://github.com/BhargavaKandala/BayMax-V0.1/commit/578d823) |
| [23 · Prescription history, schedule imports and follow-up reminders](Sprint-23.md) | Search prescriptions, approve time-limited reminders and see unbooked return dates. | Unsigned pilot entries only. Physical notification timing remains unverified. | [9bd158e](https://github.com/BhargavaKandala/BayMax-V0.1/commit/9bd158e) |
| [24 · Prescription renewals, approved extensions and course tracking](Sprint-24.md) | Request a renewal, review doctor-approved dates and track recorded doses. | Unsigned pilot only. Earlier imports show progress without renewal access. | [Test history](https://github.com/BhargavaKandala/BayMax-V0.1/commits/main/backend/tests/test_renewals.py) |

## Open dependencies

- **Drug interactions** need independent clinical review of the [rules and translations](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/src/data/INTERACTIONS.md) and coverage beyond selected oral medicines.
- **Consultations** support written questions, scheduled calls and summaries. Relay testing passed locally. Hosted access and real-device reminders need testing. Fees remain in the backlog.
- **Prescriptions** are for fictional profiles. Clinical review, regulatory assessment, signing and pharmacy integration remain open.
- **DocTrace** requires a provider-issued pilot key before live registration checks. Public service health alone cannot confirm authenticated access.
- **Firebase** remains on Spark. Real SMS and physical push delivery have separate prerequisites. No billing change was made.
- **Pharmacies** need an authorized partner feed for automated ordering and live prices.
- **Device testing** still needs physical phones and Bluetooth hardware. See the [device checklist](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md).

## Keeping this current

When a sprint ships, add its number, scope, evidence and remaining dependencies to this table and the CSV. Update the total and link its walkthrough from [Home](Home.md). Count a sprint once even when it spans several commits. Keep future proposals outside the executed total.
