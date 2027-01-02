# Sprint 22 · Prescriptions, follow-ups and consultation PDFs

**Use fictional profiles and medicines only.** BayMax saves an unsigned pilot prescription with a video visit. It cannot authorize treatment or dispensing. The workflow does not generate medical advice, validate dosing, check this prescription for interactions, change the elder’s schedule or send an order to a pharmacy.

## Doctor walkthrough

1. Finish a [two-person video visit](Sprint-20.md). Both participants must connect and leave. Open **Video appointments → Visit summaries → Write summary** within seven days of the first confirmed connection.
2. Enter the discussion and optional next steps. For a suggested return date, enter **Follow-up in days** from 1 to 90. Leave it empty if there is no recommendation.
3. Choose **Add prescription item**. Enter a fictional medicine name, strength and form, dose, route, frequency and duration. Instructions are optional. **Save** adds the item to the draft. Repeat for up to eight entries. Duplicate names are blocked.
4. Select **Review summary** and check the elder, date and each item. **Back** lets you correct or remove entries. When the list is right, select **Review complete · Approve prescription**, then **Share and finish visit**. The shared record cannot be edited. A visit without medicines can still be shared.

| Enter a fictional prescription | Review the record as the elder |
| --- | --- |
| ![Doctor entering a sample prescription](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/prescription-form.png) | ![Elder viewing the sample prescription and return date](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/prescription-received.png) |

## Elder walkthrough

Open **Video appointments → Visit summaries**. The suggested date is calculated from the original appointment using India Standard Time. A suggestion does not reserve a time.

Select **Book follow-up** to see this doctor’s openings after the original visit. Only times the doctor has published are available. The appointment calendar covers the next 14 days, so a later suggested date might have no openings yet. Select a time, review it and confirm. The summary now shows the booked time. Use the calendar to reschedule or cancel. Cancelling releases the follow-up link so you can choose another time. Only one follow-up can be linked to each original summary.

| Choose the next visit | Decide whether the doctor can save a copy |
| --- | --- |
| ![A suggested date and an available time with the same doctor](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/prescription-follow.png) | ![Visit-specific permission for the doctor's PDF](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/prescription-grant.png) |

## Save a PDF privately

The elder selects **Download PDF → Save**. A browser starts the download. Android opens the system file picker. The file contains the appointment time, names, registration, discussion, next steps, any suggested return date and the approved prescription. Check the calendar for current bookings. PDF headings are in English. The original text is preserved when the server has the needed font. If it cannot render the text reliably, read the in-app record instead.

Doctor downloads start off. The elder can choose **Allow doctor to download PDF → Approve sharing** for this visit alone. Only the original verified doctor can download during the remaining seven-day window. **Stop doctor PDF access** blocks future copies. Vitals permissions are independent.

**Remove summary → Erase for both** removes the note and prescription from both accounts. It preserves booked appointments. Removal and revocation cannot recall previously saved copies.

## GitHub exercise

Open [the access tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_visit_plans.py) and find `test_pdf_rechecks_access_after_rendering`. Compare the four ways access can change with the [download handler](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/app/api/v1/visit_documents.py). Open **History** and locate the same change in [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions). Use only fictional data in issues. Never attach a patient PDF.

[Prescription history and reminders](Sprint-23.md) · [Visit summaries](Sprint-21.md) · [Sprint tracker](Sprint-tracker.md) · [Project guide](Home.md)
