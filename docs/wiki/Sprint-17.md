# Sprint 17 · Review medication schedules

MS-007 covers adding, editing and archiving medicines. Sprint 17 builds on the existing offline editor. You can now see the proposed schedule beside the previous one, spot shared reminder times and review changes after sync.

## Try the review screen

Use fictional medicines. Sign in as the elder and open **Today’s schedule → Manage medicines**. A linked caregiver with editing permission can open **Manage medicines** directly on the family dashboard.

1. Choose **Add medicine**. Type at least two characters to search the bundled list. Name prefixes appear first, followed by matches inside a name. You can also type a custom name. Set a sample dose, meal instruction, days and reminder times.
2. Save a second sample medicine with the same weekday and time. **Other reminders at the same time** lists the matching medicines and shared days. Choose **Back** to change the time or **Confirm schedule** to keep it. This compares reminder times only. It cannot check drug interactions.
3. Open an existing medicine, change a reminder and select **Save medicine**. Review the old and proposed details and the next scheduled time in India. **Back** keeps the draft. **Confirm schedule** saves it. A time added after it has already passed does not create a missed dose for that earlier time.
4. Changing the name or dose clears saved [refill plans](Sprint-15.md) and [price quotes](Sprint-16.md) on sync. Count the pills again. Existing orders with the pharmacy stay in place.
5. Choose **Archive medicine** to stop reminders. Review the details, then cancel or confirm. Archiving also clears refill plans and prices. Recorded doses and the synced change log remain.

| Timing overlap | Review before saving |
| --- | --- |
| ![A shared reminder time for two fictional medicines](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/schedule-overlap.png) | ![Reviewing a sample dose change and its effect on saved plans](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/schedule-review.png) |

## Check who changed a schedule

Open **Schedule history** in **Manage medicines**. A read-only caregiver can use **Schedule history** on the dashboard. Events show the role of the person who made the change and when the server received it. Use **Older changes** or **Newer changes** to page through records. **Refresh** returns to the newest page.

The elder sees synced additions, edits and archives. Caregivers see only changes received during their current link. A previous version from before the link stays hidden. Removing the link ends access. History requires a connection. Several offline edits to one medicine can arrive as one synced change.

[View the sample change log](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/schedule-history.png)

## GitHub exercise

Open [the mobile tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/tests/schedule.test.ts). Find the Friday reminder that rolls over to the following Friday. Compare the test with the [server tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_schedule_history.py) for a new morning time added after noon. On the **History** tab for either file, open its commit and match the ID in [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions). The [sprint tracker](Sprint-tracker.md) links each iteration to its evidence.

[Back to the project guide](Home.md)
