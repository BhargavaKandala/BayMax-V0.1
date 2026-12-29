# Sprint 4 · Weekly caregiver reports

MS-110 gives each linked caregiver a weekly view of medicine records, alerts and follow-up. Open **Family dashboard**, select an elder and tap **Weekly report**. No email address or extra setup is needed.

## Read the report

- **Last week** shows the completed Monday–Sunday week in India time. **This week** includes only doses due through the current time. A new link starts with the current week.
- The percentage counts scheduled doses marked as taken. In the example, 11 of 14 doses were recorded, or 79% after rounding. The two medicines account for six and five records. Days with no scheduled doses show a dash.
- The comparison uses the same period one week earlier. For example, Wednesday at noon compares with the previous Monday through Wednesday at noon. The comparison is hidden when either period has no doses or the link lacks the earlier coverage.
- **Alerts** counts missed-dose notices and SOS requests for this care link. Push issues and unanswered callbacks can refer to those same alerts. Open the [alert history](Sprint-3.md) to investigate.

<img src="https://raw.githubusercontent.com/BhargavaKandala/BayMax-V0.1/main/docs/screens/weekly.png" alt="Fictional weekly report showing 11 of 14 doses recorded, 79 percent compared with 71 percent, and one SOS" width="360">

## Try it with fictional data

1. Complete the [care-circle walkthrough](https://github.com/BhargavaKandala/BayMax-V0.1/wiki#a-five-minute-walkthrough). Open the weekly report in the caregiver window and check the SOS count.
2. On the elder account, schedule a sample reminder a minute or two ahead. After it comes due, mark it taken. Refresh the family dashboard and select **This week**. Check the daily bar and medicine total.
3. Repeat with the elder offline. Reconnect and allow sync to finish. The recorded count should increase once. A missing entry can reflect a sync delay, and a confirmation is a self-report.
4. Remove the care link. The old report is no longer available. A new invitation starts a new reporting period.

The dashboard refreshes reports automatically while active. Reports require a connection. Monday starts a new week without generating an email, an external push or a permanent copy of the report.

## GitHub exercise

Find the year-end example in [test_weekly.py](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_weekly.py). Predict what happens after the same late record arrives twice. Open [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml) and locate the API tests and the Firebase emulator check. Use the [learning plan](GitHub-learning-plan.md) to turn one observation into a reproducible issue.

Doctor sharing and vitals remain separate backlog items. This report uses existing medicine records and caregiver alerts.
