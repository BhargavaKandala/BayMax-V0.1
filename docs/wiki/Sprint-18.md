# Sprint 18 · Drug interaction warnings

BayMax checks a new or edited medicine against the elder’s active list on this device. The check works offline even when reminders fall on different days or at different times. [Sprint 17](Sprint-17.md) still handles reminders that share a time.

**Pilot coverage is limited.** The [evidence register](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/src/data/INTERACTIONS.md) covers 125 selected pairs from ten U.S. prescribing labels in [NLM DailyMed](https://dailymed.nlm.nih.gov/dailymed/about-dailymed.cfm). The rules and six translations still need independent clinical review. A missing warning cannot establish safety.

## Try a fictional schedule

1. In **Today’s schedule → Manage medicines**, add **Simvastatin** at 08:00. Enter a fictional dose and meal instruction.
2. Add **Clarithromycin** at 19:00. Choose **Save medicine**. The warning gives the pair, the label’s restriction and the potential effect. Open **DailyMed §7.1** to inspect the [source label](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=8f55d5de-5a4f-4a39-8c84-c53976dd6af9) online.
3. Choose **Back** to revise the draft or **Cancel** to discard it. **I’ve read the warnings** opens a separate schedule review. Confirming only records a schedule. It provides no medical approval.
4. Open **Interaction warnings** or **Drug interactions** from the medicine list to check saved entries again after sync. A linked read-only caregiver can open **Drug interactions** on the dashboard for the synced list. This view needs a connection and checks the current link.

![A fictional pair with a label reference and a separate review step](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/interaction-warning.png)

## What to do with a warning

For a real combination, contact a doctor or pharmacist promptly to discuss the medicines and possible alternatives. Do not change treatment on your own. The app distinguishes **contraindicated**, **avoid together** and **clinical review**. It cannot recommend a substitute, evaluate your dose or verify that separating reminders solves an interaction.

Enter the generic name as printed on the pack. BayMax flags unrecognized names. Brands, combination products and medicines outside the selected oral pairs can be missed. Archived entries and unreceived edits on another device are outside the local check.

The checker makes no external lookup while you type. Normal BayMax sync still applies. Opening the label takes you to DailyMed with the public product identifier. The link contains no personal details or medication list.

## GitHub exercise

Open the [catalog](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/src/data/interactions.json) and search for **Clarithromycin**. Compare it with the [test for rivaroxaban](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/mobile/tests/interactions.test.ts). Then open **History** and match the commit to the [Actions run](https://github.com/BhargavaKandala/BayMax-V0.1/actions). Use fictional data only in an issue or pull request.

[View all sprints](Sprint-tracker.md) · [Project guide](Home.md)
