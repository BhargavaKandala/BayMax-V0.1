# Sprint 19 · Ask a doctor about medicines

An elder can send a private written question to a verified doctor and receive one reply in BayMax. Use fictional profiles for this pilot. Replies can take time. For urgent help, contact emergency services immediately.

## Try the interaction check

1. Open **Today’s schedule → Manage medicines**. Save a fictional Sertraline entry. Enter Linezolid at a different reminder time and select **Save medicine**.
2. Review the pair, the potential effect and the [prescribing label, section 7.1](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=fda754f6-d0f3-4dce-a17a-927d64f912f7). Choose **Ask a doctor** before confirming the proposed entry. You can also start from **Manage medicines → Doctor consultations**.
3. When you return from the consultation, the warning still needs review. **Back** returns to the draft. **Cancel** discards it. An answer never changes the medicine schedule or clears the warning.

The offline catalog has grown from 125 to **252 pairs across 167 ingredient names**. The four additional source labels cover sertraline, apixaban, amiodarone and spironolactone. The [evidence register](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/src/data/INTERACTIONS.md) lists all 14 sources and how to check them. Missing warnings cannot establish safety. A qualified clinician still needs to review these rules and their translations before patient use.

## Send a private question

1. The doctor signs in under **Doctor access**, completes [registration review](Sprint-6.md) and generates a fresh pairing code. It lasts up to 15 minutes.
2. Enter the doctor’s mobile number and eight-digit code. Confirm the name, council and registration. Write your question and select only the medicines you want to include. Initially none are selected. **Proposed** marks an unsaved medicine.
3. Choose **Review sharing**. Check the recipient, your name, question and optional medicine names and doses. Choose **Back** to edit or **Approve and send** to submit. A single-use code covers one question. If the connection drops, check your consultations before trying again.
4. The doctor opens **Unanswered questions** on the doctor dashboard, writes a response, chooses **Review reply**, then **Send reply**. The elder can reopen **Doctor consultations** to read it. The open list refreshes every 15 seconds and also has a **Refresh** button.

| Check what will be sent | Read the response |
| --- | --- |
| ![Review of two fictional medicines and the selected doctor](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/consultation-review.png) | ![A written reply in the elder’s consultation list](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/consultation-reply.png) |

## Who can see the exchange?

Only the elder and the recipient’s verified doctor account can open it. The doctor has up to seven days, limited by credential validity. A paused or revoked registration blocks doctor access. The elder can use **Remove consultation** to delete both in-app copies, including the reply. Copies already saved elsewhere cannot be recalled. The elder’s history remains until removal.

Consultations need a connection. They send a snapshot of the selected details. They grant no access to future changes, vital readings, dose logs or PDF reports. Existing [vitals permissions](Sprint-12.md) are separate. Removing a consultation leaves them unchanged and ending vitals sharing leaves the consultation unchanged. Caregivers cannot open or send these exchanges.

This sprint covers written medication consultations. For bookings and video visits see [Sprint 20](Sprint-20.md). [Sprint 22](Sprint-22.md) adds unsigned pilot prescriptions to video visits. Billing remains outside the pilot.

## GitHub exercise

Open [the consultation tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_consultations.py). Find the case where two requests use one code. Open **History**, then match the commit to [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions). Compare the tests with the [six-language browser walkthrough](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/tests/consultations.cjs). Use fictional questions and names only in GitHub issues.

[See the warning screen](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/consultation-warning.png) · [Sprint tracker](Sprint-tracker.md) · [Project guide](Home.md)
