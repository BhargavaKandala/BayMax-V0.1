# Sprint 13 · Pill counts and refill reminders

MS-022 lets an elder and their linked caregivers see the same estimate of how many whole pills remain. Each medicine has its own count and alert threshold. Counting is optional. It never changes the schedule, prescription text or reminders.

## Try a refill with two fictional accounts

Use the [local preview](https://github.com/BhargavaKandala/BayMax-V0.1#try-it-on-windows) in two separate browser sessions. Follow the [care circle walkthrough](Sprint-2.md) to link an elder and a caregiver. Use a fictional medicine with one daily reminder and one whole tablet per dose.

1. On the elder's home screen, open **Pill counts**. Choose **Start counting** under the sample medicine.
2. Enter **8** pills on hand and **1** whole pill per dose. Keep the alert at **7** days. Save and select **Done**.
3. In the elder session, mark the fictional dose as taken. When the dose syncs, open **Pill counts** again. Both sessions should show **Low supply** with seven pills left.
4. On the caregiver dashboard, open **Pill counts** and select **Add refill**. Enter **12** pills added. The preview shows the new total of **19**. Save once. Look for **+12** under **Recent refills**. Both sessions should show 19 after refresh.
5. Choose **Update count** and enter **3** as the new physical total. Save to see **Refill soon**. Changing the count does not create a refill entry.
6. Choose **Stop counting** and read the confirmation. **Cancel** keeps the count. Confirming deletes this medicine's count, refill history and saved [refill plans](Sprint-15.md). The medicine stays on the schedule.

| Elder after a synced dose | Caregiver after adding 12 |
| --- | --- |
| ![Seven tablets left at the low supply threshold](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/pill-counts.png) | ![Nineteen tablets left and a dated refill of twelve](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/refill-history.png) |

## How to interpret the estimate

- Enter whole pills per dose yourself. Use this feature only when that number is the same at every scheduled time. BayMax never converts free-text dosage instructions into pill counts.
- BayMax divides complete doses by scheduled doses per week, multiplies by seven and rounds up. A twice-daily schedule with 14 pills at one pill per dose gives seven estimated days. For selected weekdays this is an average, so the actual day you run out may differ. Check the physical supply.
- Set the first alert between 3 and 30 days. The default is seven. A separate refill reminder appears at three days or less. If fewer than one complete dose remains, the screen says so. If an update crosses multiple thresholds, the current warning takes precedence.
- Stock changes require a connection. Offline confirmations affect the count after sync. A confirmation dated before the latest physical count is already covered by that count. Repeated syncs and snoozes do not subtract pills again.
- **Add refill** adds only the new pills and keeps the last ten refills. **Update count** replaces the current total. Changes to a medicine's name or dosage pause counting until someone checks the physical count again.

## Family access and alerts

A linked caregiver can see the count. Only the elder and caregivers with schedule editing enabled can change it. If another person edits first, check the refreshed numbers and enter the change again if still needed. Removing the link ends access.

The open home screen and family dashboard refresh about every 12 seconds. The [Firebase pilot](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/FIREBASE.md) also supports a private Android reminder when supply enters a more urgent state. Caregiver quiet hours suppress these notifications. The dashboard warning remains available. When supply is low, select [Find a pharmacy](Sprint-14.md) to search the offline directory. Opening the locator leaves counts and records unchanged. No pharmacy order or purchase is placed.

## GitHub exercise

Open [the stock tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_stock.py) and find `test_concurrent_refills_cannot_double_count`. Predict which request can succeed when two accounts use the same count. Compare the expected status codes with the [API guide](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/README.md#medicine-supply).

In [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), open the latest run. Expand the Firebase step to find the simulated stock alert. The concurrent database test runs separately on [local PostgreSQL](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md). The [GitHub learning plan](GitHub-learning-plan.md) explains how to turn an observation into a reproducible issue with fictional data.

[Back to the project guide](Home.md)
