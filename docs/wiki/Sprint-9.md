# Sprint 9 · Doctor access history

Elders can see when BayMax first released their records to a doctor's dashboard each day, which PDF reports it issued, and when sharing changed. They can also stop future PDF downloads while keeping dashboard access.

## Try it with two fictional accounts

1. Follow the [Sprint 8 walkthrough](Sprint-8.md) to pair an elder with a verified test doctor. Select **Allow PDF downloads**. Keep both sessions online.
2. As the doctor, open the patient's dashboard and download a 7-day PDF. Leave the dashboard open for a few refreshes.
3. As the elder, open **Vitals**, **Doctor sharing**, then **Doctor access history**. Check the doctor's name, council and registration number. Use **Refresh** to see new activity and **Show more** for older entries.
4. Go back to **Doctor sharing**. Select **Stop PDF downloads** under that doctor. Confirm the share now says **View only**. The doctor can still see the dashboard and any previously authorized dose records. The download button disappears on the next successful refresh, normally within five seconds.
5. Select **Remove access** to end dashboard access too. Reopen history. The earlier entries remain visible to the elder. To permit new PDFs, pair again with a fresh code and explicitly enable downloads.

![Fictional elder activity showing PDF issuance and downloads stopped](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/doctor-activity.png)

## Read the entries

| Entry | Meaning |
| --- | --- |
| Sharing approved | The elder granted access. The entry shows the original scope and PDF permission. |
| First dashboard access of the day | The server released data for that share for the first time on that India calendar date. Automatic refreshes can trigger this entry. It cannot establish that the doctor read the data. |
| PDF issued | BayMax authorized a 7- or 30-day report and made it available. The recipient may cancel saving it. |
| PDF downloads stopped | The elder withdrew PDF permission. Copies already released remain with the recipient. |
| Previous sharing replaced | A new approval closed the previous share for this doctor. |
| Access removed | The elder ended the share. |

Only the elder can open history. The window covers the last 30 days, starting with activity recorded after this upgrade. The log omits readings, medicine names, phone numbers and file contents. Automatic expiry, failed requests and registry decisions do not create activity entries. Check **Doctor sharing** for current permissions.

## GitHub exercise

In [Code](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_doctor_activity.py), find the test that stops PDF access during generation. In [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), open the latest successful run and find the Firebase emulator result. For a practice issue, describe what should happen if two doctor windows refresh at the same time. Use fictional examples only.

[Back to the project guide](Home.md)
