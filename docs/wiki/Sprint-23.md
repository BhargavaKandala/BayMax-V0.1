# Sprint 23 · Prescription history and reminders

Use fictional data. This pilot uses unsigned prescriptions. It does not authorize treatment, verify a dose, interpret directions or order medicine.

## Find an earlier prescription

Sign in as the elder and open **Medicines → Prescription history**. You can also open it from **Video appointments → Visit summaries**. Search by doctor or medicine. Each matching visit shows the full prescription so you can review it in context. The newest shared records appear first. The history needs a connection.

Only the elder can import from this list. If the doctor’s verification lapses, the record stays readable and imports stop. Removing the summary removes its history entry.

## Add one reminder schedule

1. Pick a fictional item and select **Set reminders**. Check the strength, dose, route and original instructions. The name and dose details are locked.
2. Choose a meal instruction and enter 1–90 calendar days including today. Select **Every day** or individual weekdays. Enter up to four different times in India Standard Time. At least one reminder must fall in the future within the chosen dates.
3. Tap **Review schedule**. Check any interaction warnings, overlaps, the next reminder and the end date. The interaction catalog covers selected names and pairs only. **Back** leaves your schedule unchanged.
4. Choose **Approve and add reminders**. Only this item is added. Linked caregivers can see the new schedule under their existing permissions. The visit discussion, doctor details and other prescription lines stay private.
5. Open **Medicines** to adjust times or archive the item early. The original prescription is unchanged. Removing a summary leaves approved reminders in place. After the last day, new doses stop appearing, including offline.

| Search visit records | Approve a schedule | Check an unbooked return visit |
| --- | --- | --- |
| ![Results for a fictional doctor](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/course-history.png) | ![Approval with timing and sharing details](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/course-approval.png) | ![Home screen with a suggested return date](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/course-due.png) |

## Check a follow-up

A suggested date reserves no appointment. The home card appears the day before and remains through the suggested day. Open **Visit summaries** and choose **Book follow-up** to select a published time with the same doctor. Booking replaces the suggestion with the normal appointment reminder. Cancelling restores the prompt while the date is still current.

On Android, the local notification is scheduled for 9 AM IST on the suggested day if synced in advance. Notification access and free alarm slots are required. Medication reminders take priority. Reopen BayMax to sync a change from another device. The browser shows the in-app card only.

## When an import is unavailable

- Each line can be imported once. A matching active medicine name or recognized ingredient also blocks a duplicate. Check **Medicines** before retrying.
- If the combined strength, dose and route exceed 60 characters, BayMax keeps the original text and blocks the import.
- If the schedule changed during review, sync and reopen the entry. The server checks versions before saving.
- Use Sprint 23 or later on linked devices. Earlier clients cannot enforce end dates and do not receive these schedules through offline sync. Time-limited items are excluded from pill counts and pharmacy orders.

## GitHub exercise

Open [the import tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_prescriptions.py) and find `test_two_devices_import_once`. Open the file history and locate the same commit in [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions). The server step runs SQLite, which skips this concurrency test. Compare the skip condition with [the separate PostgreSQL results](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md). The PostgreSQL test expects one successful request and one conflict.

[Renewals and course progress](Sprint-24.md) · [Prescription and PDF walkthrough](Sprint-22.md) · [Sprint tracker](Sprint-tracker.md) · [Project guide](Home.md)
