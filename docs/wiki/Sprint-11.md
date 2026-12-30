# Sprint 11 · Reviewer corrections and application history

A reviewer can ask a doctor to fix one field before verification continues. A correction pauses approval and repeat registry checks. The doctor can replace the request or withdraw it. Only the signed-in doctor can see their recent applications.

## Try the correction flow

1. Follow the [Sprint 10 guide](Sprint-10.md) to submit a fictional doctor in the local preview. Try a registration such as `OLD-11`.
2. In a separate private PowerShell window at the repository root, list pending applications. Copy the ID of the fictional request you just submitted.

```powershell
$env:DATABASE_URL = 'sqlite+aiosqlite:///./preview.db'
Set-Location backend
$python = '.\.venv\Scripts\python.exe'
& $python review_doctor.py pending
$id = Read-Host 'Fictional application UUID'
& $python review_doctor.py correct $id --reviewer demo-reviewer --field registration
& $python review_doctor.py corrections
```

3. In **Doctor access**, select **Refresh**. Look for **Correction requested** and the highlighted registration field. Reviewers can flag the full name, council or registration number. They cannot send free-form messages through this control.
4. Choose **Edit application**. Change the registration to `SIM-11` and select **Replace application**. Case or spacing changes alone do not count. If the live provider is configured, explicitly allow DocTrace checks again.
5. Run `& $python review_doctor.py pending` again. The replacement has a new ID and needs fresh review. The previous ID can no longer be approved. A registry lookup already sent can finish, but its result cannot clear a correction hold.
6. Open **Application history**. Check that the newest request is pending and the previous one says **Replaced** with its flagged field. The list shows up to ten submissions, newest first, with submission times in India Standard Time. Open it again to refresh.

| Correction request | Private history after a later approval |
| --- | --- |
| ![Fictional doctor asked to update a registration number](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/doctor-correction.png) | ![Three recent fictional doctor applications](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/application-history.png) |

## Pilot operations

The preview never uses a live key. Follow [pilot setup](Sprint-8.md) for the private Firebase service and [pilot usage](Sprint-10.md) for quota checks. Use the [operator commands](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/README.md#review-doctor-applications) against the appropriate database. Keep contact details, application IDs and credentials private.

The history contains the verification method, registration, council, submission time, current outcome and any flagged field. It excludes reviewer identifiers, private references, phone numbers and patient records. Older replacements recorded before Sprint 11 may still appear as withdrawn.

## GitHub exercise

Open the [correction tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_application_corrections.py). Find the test that requests a correction while a registry lookup is running. In [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), open the latest check and find the Firebase emulator step. Compare that result with the [local PostgreSQL concurrency test](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md).

[Back to the project guide](Home.md)
