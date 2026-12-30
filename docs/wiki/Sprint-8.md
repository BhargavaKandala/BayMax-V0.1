# Sprint 8 · Doctor PDF reports and DocTrace setup

A doctor can download a dated copy of records an elder has agreed to share. Each share starts with PDF downloads off. Existing shares stay view-only until the elder approves a new pairing code.

## Try a report with fictional records

1. Follow the [doctor review guide](Sprint-6.md) to create a verified test doctor in the local preview. The preview uses fictional records and cannot contact DocTrace.
2. In **Doctor access**, select **Create pairing code**. In a separate elder session, open **Vitals → Doctor sharing → Add doctor**. Enter the doctor's phone and code.
3. Tap **Continue**. Choose [the vitals and access period](Sprint-12.md), then select **Allow PDF downloads**. Leave **Also share recorded doses** off for a vitals-only report. Select **Review sharing** and confirm the doctor's name, council, registration, expiry and permissions before approving.
4. On the [doctor dashboard](Sprint-7.md), open the patient, choose **7 days** or **30 days** and select **Download PDF**. Android opens a document picker. On the web, check browser downloads. Save to a private location.
5. The PDF covers each vital the elder selected, even when the dashboard shows one chart. It lists dates in India Standard Time, latest values, means, counts and individual readings. A separate dose section appears only with dose permission. Check that the vitals-only copy has no medicine names.
6. In the elder session, select **Remove access**. New downloads stop immediately. Previously saved files remain with the recipient. A new pairing with downloads off also closes the old permission.

[View a fictional example with dose sharing](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/docs/screens/doctor-pdf.png)

## Enable DocTrace on the private Windows pilot

The public health endpoint works without credentials. It cannot confirm live access. [DocTrace](https://doctrace.scangeni.us/) is an independent verification service. Request its pilot key from [the provider](mailto:doctrace@scangeni.us?subject=BayMax%20pilot%20access). Confirm terms and available lookups before enabling the service. Keep credentials out of chat, browser code, mobile builds and Git.

From the repository root, install updated dependencies and check connectivity.

```powershell
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements-firebase.txt
.\setup-doctrace.ps1 -CheckOnly
```

Once the key arrives, run the following under the Windows account that starts the [Firebase pilot](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/FIREBASE.md). Enter just the key at the masked prompt. Restart any running pilot for changes to take effect.

```powershell
.\setup-doctrace.ps1
.\start-firebase.ps1 -UseFirebaseCli
```

The script encrypts the key with Windows DPAPI in the local pilot folder. A server environment key takes precedence. A registry export and DocTrace cannot run together. Repeating setup replaces the stored key. The demo OTP preview remains isolated.

## Verify the first application

- Use an authorized new application. Only council and registration number go to DocTrace. Existing manual applications keep their original review path.
- In a second private terminal, run `.\start-firebase.ps1 -Review @('pending')`. The output contains personal information. A fresh **MATCH** still requires an operator to independently verify identity and phone ownership before approval. Follow the [operator instructions](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/README.md#automated-registry-checks).
- **UNAVAILABLE** blocks access. For HTTP 401 or 403 check the key and permissions. For 429 check quota before retrying. The worker rechecks eligible DocTrace applications every 12 hours. Each lookup can consume pilot quota.
- A mismatch or adverse standing requires review. Revocation during generation blocks release of the PDF. An expired registration or consent also blocks a new download.

## GitHub exercise

Find the [revocation test](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_doctor_pdf.py), then open [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml). Look for the server tests and the Firebase emulator's PDF permission check. In an issue about a download failure, include only the platform, selected period, permission state and steps using fictional data. Never attach a patient report or key.

[Back to the project guide](Home.md)
