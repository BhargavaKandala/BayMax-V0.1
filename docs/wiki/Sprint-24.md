# Sprint 24 · Renewals and course progress

Use fictional accounts and medicines. An approval in this pilot extends reminder dates only. The prescription stays unsigned. Do not use it for treatment or dispensing. BayMax does not send orders to a pharmacy.

## Read the course tracker

Sign in as the elder. Open **Medicines → Course tracker** or **Video appointments → Visit summaries → Course tracker**. Use **Refresh** after a change on another phone. The tracker needs a connection. Approved reminders can still run offline after sync.

- **Active course** means the end date has not passed. The card shows how many doses due so far have a synced confirmation. The bar compares confirmations with the full scheduled count.
- **Course ended** means the last scheduled day has passed in India Standard Time. A finished calendar period cannot tell you whether every dose was taken. Late offline confirmations can change the count after sync.
- **Medicine archived** means reminders were stopped early or archived manually. Archived items cannot be renewed.

## Request and review

1. Start with a fictional [prescription import](Sprint-23.md) made on Sprint 24 or later. Choose **Request renewal** from the course card.
2. Check the doctor, medicine, times and end date. Enter 1–90 additional days. Select **Share and request renewal**. The original verified doctor sees the patient's name, one prescription line, its end date, the request dates and the requested duration. This request grants no access to dose logs, other medicines, vitals or the consultation PDF.
3. To cancel before applying, select **Withdraw request** and confirm. A pending request expires after seven days.

| Track an imported course | Ask the original doctor |
| --- | --- |
| ![Course tracker for a fictional medicine](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/renewal-tracker.png) | ![Elder checking what the doctor receives](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/renewal-request.png) |

## Decide as the doctor

Open **Renewals → Review request**. Read the original line. To decline, choose **Decline request → Confirm decline**. To approve, enter a duration no longer than requested, choose **Review new dates** and confirm with **Approve extension**. A decision removes the request from the pending list. Reminders stay unchanged.

## Confirm the new dates as the elder

Reopen **Course tracker**. Select **Review new dates** and check the approved period, existing schedule and any interaction warnings. **Update reminders** applies the change. Linked caregivers see the updated schedule under their existing permissions. They cannot request, approve or accept a renewal.

| Doctor reviews a shorter extension | Elder checks the dates | Updated schedule |
| --- | --- | --- |
| ![Doctor approves four of five requested days](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/renewal-decision.png) | ![Elder reviews dates and reminder details](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/renewal-extension.png) | ![Updated reminder end date and decision history](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/renewal-extended.png) |

The decision has a **Respond by** deadline. It expires after seven days or at midnight after the first approved day, whichever comes first. An active course continues on the same schedule. If the previous period has ended, BayMax creates a new course starting on the approved date. It does not insert doses into the gap. An extension needs a future reminder in the approved period.

## If a request is unavailable

- Imports from earlier versions lack a reliable link to the original prescription line. Their progress remains visible. BayMax never guesses a doctor from a medicine name.
- A schedule edit invalidates an outstanding decision. Refresh and review the latest schedule. New approvals require a current credential. Duplicate active medicines block application.
- Removing the visit summary erases its renewal requests and decisions. Approved reminders already in the schedule remain until their end date or manual archiving.

## GitHub exercise

Open [the renewal tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_renewals.py). Find `test_renewal_is_private_and_requires_all_three_confirmations`. Locate the assertion showing that the original end date survives doctor approval. Then compare it with the result after elder confirmation. Use the file's **History** to find the commit and its [Actions run](https://github.com/BhargavaKandala/BayMax-V0.1/actions).

[Prescription imports](Sprint-23.md) · [Sprint tracker](Sprint-tracker.md) · [Project guide](Home.md)
