# Interaction evidence and maintenance

BayMax edition `2027-01-01.2` contains **252 selected pairs across 167 ingredient names**. [NLM DailyMed](https://dailymed.nlm.nih.gov/dailymed/about-dailymed.cfm) publishes U.S. product labeling submitted to FDA. We used the full prescribing information for oral products with NDA or ANDA identifiers. The [catalog](interactions.json) records manually selected partners, warning categories and plain-language effect keys. No full label text ships in the app.

This is a limited pilot for fictional profiles. Neither the derived rules nor their translations have independent clinical validation. India-specific formulations and recommendations may differ. A qualified pharmacist or clinician should review the rules and translations before patient use.

## Source register

Each link opens the current label. Its version may differ from the pinned version shown below and in the warning.

| Label | Application · version · effective date | Section | Pairs | Reason for review |
| --- | --- | --- | ---: | --- |
| [Simvastatin](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=8f55d5de-5a4f-4a39-8c84-c53976dd6af9) | NDA019766 · v11 · 2025-03-28 | 7.1, 7.2 | 20 | Muscle injury or higher digoxin exposure |
| [Tizanidine](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=60c27d35-7349-4fc6-86ad-70fffdbe3e08) | NDA021447 · v2 · 2026-01-02 | 7.1, 7.2 | 11 | Low blood pressure and sedation |
| [Febuxostat](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=54de10ef-fe5f-4930-b91d-6bbb04c664bd) | NDA021856 · v18 · 2026-12-15 | 7.1 | 2 | Toxicity of the other medicine |
| [Sertraline](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=fda754f6-d0f3-4dce-a17a-927d64f912f7) | NDA019839 · v7 · 2023-08-08 | 7.1 | 33 | Serotonin syndrome, arrhythmia, bleeding or higher exposure to the other medicine |
| [Clopidogrel](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=de8b0b67-eb25-4684-83b5-7ad785314227) | NDA020839 · v5 · 2025-05-30 | 7.2, 7.8 | 3 | Reduced antiplatelet effect or higher repaglinide exposure |
| [Rivaroxaban](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=10db92f9-2300-4a80-836b-673e1ae91610) | NDA022406 · v65 · 2026-09-10 | 7.2, 7.3, 7.4 | 7 | Bleeding or reduced anticoagulant effect |
| [Apixaban](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=7be1f4c1-bb2f-4ded-ae9a-515d2a22f93e) | NDA202155 · v5 · 2026-12-28 | 7.2, 7.1, 7.3 | 8 | Bleeding or reduced anticoagulant effect |
| [Amiodarone](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=4c4ec9b0-13a5-49a8-b57b-b3f64e4316a7) | ANDA075135 · v27 · 2025-07-14 | 7 | 13 | Rhythm, bleeding or altered exposure to the other medicine |
| [Warfarin](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=ac117f50-8e67-4203-8d97-e53dd0687c20) | ANDA202202 · v3 · 2026-11-03 | 7.3, 7.2 | 65 | Bleeding or altered anticoagulant effect |
| [Digoxin](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=51925501-ab5b-4e12-a67e-ec2b4b592e83) | ANDA077002 · v15 · 2026-11-19 | 7.2, 7.3 | 48 | Altered digoxin exposure or a slow heartbeat |
| [Lithium](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=1a62d5ae-a4a3-4b10-8281-feba134bbe3a) | ANDA079139 · v7 · 2026-06-03 | 7.1 | 24 | Altered lithium exposure or neurological effects |
| [Metformin](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=8ce6b615-2abd-4a5b-997b-11aa1aec142d) | ANDA203769 · v103 · 2026-12-08 | 7 | 8 | Lactic acidosis risk |
| [Levothyroxine](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=1e11ad30-1041-4520-10b0-8f9d30d30fcc) | NDA021402 · v1537 · 2024-02-20 | 7.1 | 8 | Reduced absorption |
| [Spironolactone](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=0fed2822-3a03-4b64-9857-c682fcd462bc) | NDA012151 · v26 · 2026-11-18 | 7.1, 7.2 | 2 | Elevated potassium or lithium toxicity |

## How to interpret a warning

- **Contraindicated** covers 22 pairs where the label prohibits concurrent use, including named examples of strong inhibitors.
- **Avoid together** covers 33 pairs with explicit avoidance language.
- **Clinical review** covers 197 pairs with potential risks or monitoring, dose, timing or other precautions. BayMax offers no individualized dosing, substitution or stopping instructions.

The mapping is intentionally selective. [Eliquis §7.1](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=7be1f4c1-bb2f-4ded-ae9a-515d2a22f93e) gives dose-dependent guidance for strong inhibitors. The named ketoconazole, itraconazole and ritonavir pairs prompt review. The clarithromycin exception stays outside this group. For example, [Xarelto §7.2](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=10db92f9-2300-4a80-836b-673e1ae91610) discusses clarithromycin as an exception. It is excluded from this rule. [Zocor §7.1](https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=8f55d5de-5a4f-4a39-8c84-c53976dd6af9) identifies clarithromycin among the contraindicated inhibitors. The tests preserve this distinction. A name appearing in a label alone cannot establish a warning.

Both engines compare whole generic names, a small explicit alias set and optional simple strengths and tablet or capsule suffixes. They ignore case and extra spaces. They do not infer ingredients from brands, combination names or spelling similarities. They cannot assess actual route, dose, timing, interactions after discontinuation, allergies, disease, pregnancy, supplements or duplicate therapy. Unknown names count separately. Even recognized names can have interactions outside this list.

## Recheck the sources

From the repository root with Python 3.12, run `python mobile/scripts/verify_interactions.py`. This uses the [DailyMed SPL API](https://dailymed.nlm.nih.gov/dailymed/webservices-help/v2/spls_setid_api.cfm) for public label identifiers only. To check a prior download, append `--cache path/to/labels` with one `<setId>.xml` file per label. The app never makes these audit requests.

The audit checks the application, active moiety, oral route, label identifier, version, effective date, the SHA-256 of normalized section text and the named partners in each specified subsection of LOINC 34073-7. It rejects duplicate or self pairs. These checks establish provenance and detect changes. They cannot judge clinical meaning or completeness.

Run the audit before a release and whenever an upstream label changes. If it fails, inspect the current full label, including exceptions, and have a qualified reviewer check the affected pairs, categories, effects and translations. Record the new version, date and section fingerprint after review, bump the catalog edition, update this table and rerun the [mobile](../../tests/interactions.test.ts) and [API](../../../backend/tests/test_interactions.py) suites. Deploy matching editions together. The caregiver view rejects a mismatched server edition.
