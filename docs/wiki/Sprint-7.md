# Sprint 7 · Registry verification and doctor analytics

A verified doctor starts with an empty patient list. An elder must approve each connection. Use fictional records for this pilot.

## Check the doctor’s registration

1. Open **Doctor access** and sign in. Enter the registered name, issuing medical council and registration number. Read the notice before selecting **Request review**.
2. BayMax checks the configured source for a unique match, current registration and clean standing. Automatic approval requires a trusted export that also links the independently verified phone to that doctor. A public register match leaves identity and phone checks with a reviewer.
3. Refresh to check progress. A stale or unavailable result pauses access. An adverse result on recheck revokes the registration. The [operator guide](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/README.md#automated-registry-checks) covers configuration, a fictional test export and rechecks.
4. After approval, create a pairing code. The elder enters the number and code under **Vitals → Doctor sharing**, checks the registration and chooses the scope. **Also share recorded doses** is optional. Follow the [consent walkthrough](Sprint-5.md) to approve or revoke access.

The standard preview uses manual review until a fictional export is configured. [DocTrace](https://doctrace.scangeni.us/) is an independent provider. Its live lookup requires a server key. The project tests use simulated responses and send no live registrations.

## Read the dashboard

The doctor’s home screen counts patients currently sharing and grants ending within 24 hours. Open one patient to review their records. The header shows the access deadline.

<img src="https://raw.githubusercontent.com/BhargavaKandala/BayMax-V0.1/main/docs/screens/doctor-analytics.png" width="740" alt="Fictional doctor dashboard with five blood pressure readings across seven days and a gap on two days">

- Choose **7 days** or **30 days**. Both include today in India time. Each tile shows the latest reading for that period. Select blood pressure, glucose or pulse to change the chart and history.
- **Average** counts every recorded measurement once. **Days logged** counts distinct dates. Two measurements on the same date count as two readings and one day.
- The chart plots one mean for each recorded day. A gap indicates missing data. For blood pressure, the two lines track systolic and diastolic values separately. The individual readings below retain their timestamps.
- **Recorded doses** appears only with dose permission. The totals count recorded confirmations by medicine name. Expand the list for times. The dashboard cannot determine whether unrecorded doses were taken.

In the example, the latest pressure is 121/78 mmHg. Five readings on five dates average 121/78.2 mmHg. The two dates without readings contribute nothing to the calculation. [View the narrow screen](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/docs/screens/doctor-analytics-mobile.png).

## Test privacy and expiry

1. Share vitals only. Verify no medicine names or dose totals appear. Approve a fresh code with dose sharing to see the additional section.
2. Use **Remove access** while the doctor is viewing the chart. New requests should fail immediately. The active dashboard polls every five seconds and clears the report on failure.
3. With a fictional registry export, set the record’s active flag to false and run the operator recheck. The doctor should lose access even if the consent deadline is still in the future. Reinstatement requires a new review and fresh consent. An outage alone pauses access and can clear on a fresh match while the original consent is still valid.

## GitHub exercise

Open [the registry tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_registry.py) and find the cases for a duplicate registration and a different phone. Then inspect [the dashboard tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/tests/doctorStats.test.ts) for the India midnight boundary. In [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), locate the server and mobile test steps. Use fictional examples only in issues and screenshots.
