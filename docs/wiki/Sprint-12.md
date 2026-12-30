# Sprint 12 · Choose what a doctor can see

An elder can share blood pressure and glucose for a three-day appointment window while keeping pulse private. The doctor sees only the selected vitals on the dashboard and in any permitted PDF. Recorded doses and PDF downloads each require a separate choice.

## Try it with fictional records

Use two browser sessions in [the local preview](https://github.com/BhargavaKandala/BayMax-V0.1#try-it-on-windows). Follow the [doctor review guide](Sprint-6.md) for the test doctor. As the elder, [add a sample reading](Sprint-5.md) for each vital.

1. In **Doctor access**, create a pairing code. It works once for up to 15 minutes.
2. In the elder session, open **Vitals → Doctor sharing → Add doctor**. Enter the doctor's sign-in number and pairing code. Choose **Continue**.
3. Check the name and number. No vitals start selected. Choose **Blood pressure** and **Blood glucose**. Leave **Pulse** off. The default duration is **24 hours**. Choose **3 days** for this example. **7 days** is also available.
4. Turn on **Also share recorded doses** and **Allow PDF downloads** for this exercise. Choose **Review sharing**. Check the registration, review deadline, selected vitals and permissions. **Edit** keeps your choices. **Cancel** discards them.
5. Select **Approve sharing**. Look for the access end time under the doctor's name. Access ends sooner if verification expires.
6. In the doctor session, refresh and open the elder's record. Check that there is no pulse tile. Switch between **7 days** and **30 days**. These controls change how much history appears. They never extend the three-day permission.

| Select vitals and duration | Review before approving |
| --- | --- |
| ![Fictional three-day share with blood pressure and glucose selected](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/sharing-options.png) | ![Review of a fictional doctor's registration and permissions](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/sharing-review.png) |

## Withdraw permissions one at a time

In the elder session, find the doctor under **Doctor sharing**. Keep the doctor dashboard open in the other session. Allow a few seconds for its next refresh.

| Elder action | What to check in the doctor session |
| --- | --- |
| **Stop sharing doses** | The recorded doses section disappears. Download a PDF and compare it with [this example](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/docs/screens/selected-vitals.png) with just blood pressure and glucose. |
| **Stop PDF downloads** | The download button disappears. The two approved charts remain available. |
| **Remove access** | The report closes and the elder disappears from the list. |

Open **Doctor access history** as the elder. The approval still shows the original choices. Look for **Dose sharing stopped** and check the scope on later PDF entries. The [history guide](Sprint-9.md) explains the first access of the day and the difference between issuing a report and saving a file.

A saved copy remains with the recipient. To change the selected vitals, extend access or restore a permission, use a new code and review the choices again. Approval replaces the previous share for that doctor. Existing shares keep their prior scope and expiry until replaced, removed or expired.

## Pilot and tests

The local preview uses fictional accounts and manual review. Live DocTrace checks require [private pilot setup](Sprint-8.md) and the doctor's permission. The public health endpoint cannot establish authenticated access. Keep keys and real records out of issue reports and screenshots.

With the preview running, run `node mobile/tests/sharing.cjs` from the repository root to check all six languages in Chrome. Run `node mobile/tests/vitals.cjs` to try both sides of the sharing flow automatically.

## GitHub exercise

Open [the sharing tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_sharing_scope.py). Find `test_dose_withdrawal_blocks_inflight_pdf`. Predict what happens if the elder stops sharing doses while a file is being prepared. Check the two response assertions, then open [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml) and find the SQLite and Firebase steps for this change.

[Back to the project guide](Home.md)
