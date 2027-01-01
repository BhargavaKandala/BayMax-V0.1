# Sprint 15 · Shared refill plans

When two people look after the same medicine, either can see whether someone has already arranged a refill. BayMax records what the family reports. **Arrange the order directly with the pharmacy.** Saving, repeating or cancelling a plan has no effect on an outside order.

To compare quotes before you plan, open [Compare prices](Sprint-16.md). A current quote for the same medicine can start a plan for one pack.

## Try a partial delivery

Use two online test accounts, an elder and a linked caregiver with permission to edit the schedule. Use fictional medicines. Skip calls, maps and real orders in this exercise.

1. As the elder, open **Pill counts**. [Start counting](Sprint-13.md) a sample medicine with **3** pills on hand and **1** per dose.
2. Choose **Plan a refill → Find a pharmacy**. [Search the directory](Sprint-14.md) for `Indore`. Choose a listing, enter **15** under **Pills to request**, then tap **Save plan**. Both people can now see it. The count stays at **3**.
3. As the caregiver, open **Pill counts → Refill plans**. Simulate an order by tapping **I placed the order**. Leave the elder's screen open and watch the status change on its next refresh. The timeline shows who made each update by role, with the time in India.
4. On the elder's screen, tap **Mark as ready**. This step is optional. When the pills arrive, choose **Record receipt** and enter **10**. Check the preview, then tap **Add to pill count**. The new count is **13**. The history shows **15 planned** and **10 received**.
5. Choose **Plan again**. A new plan uses the same pharmacy and the original **15**. Check **Cancel plan**, read the warning and confirm. The count stays at **13**. If you placed an outside order, contact the shop separately to cancel it.

| Plan and arrange | Record what arrived |
| --- | --- |
| ![A sample plan for 15 pills with three on hand](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/refill-plan.png) | ![The caregiver marked the order placed and the elder recorded ten received](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/refill-received.png) |

## Who can see or change a plan

The elder and linked caregivers see the pharmacy, quantities and status history. Only the elder and caregivers with schedule editing permission can make changes. Doctors have no access to these plans. Search words and device location stay on the phone. Saving a plan sends the pharmacy's public directory ID and quantity to the BayMax server for that medicine. Opening maps or the dialer is optional.

Each counted medicine can have one open plan. Finish or cancel it before adjusting the count, adding another refill or stopping tracking. A receipt closes the plan even if fewer pills arrived. If more arrive later, use **Add refill** for just the new amount. If another person changes the count first, check the latest details before trying again.

BayMax keeps the ten most recent plans per medicine. Changing the medicine name or dosage, archiving it or stopping the count clears its plans. Check any outstanding orders with the pharmacy. If a listing disappears from the directory, recording a receipt or cancelling still works. Choose a current listing for a new plan.

## GitHub exercise

Open [the refill tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_refill_plans.py) and find `test_concurrent_receipt`. Two people submit the same receipt. One request succeeds and the other gets a conflict. Use **History** to find the commit that introduced the test. Open [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), match the commit ID and expand the Firebase step to find the simulated receipt. The workflow runs SQLite. The [local PostgreSQL check](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md) covers concurrent writes. For a future issue, describe the starting count, the two actions and the single expected total using fictional data.

[Back to the project guide](Home.md)
