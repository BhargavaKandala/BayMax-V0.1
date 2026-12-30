# Sprint 10 · Doctor applications and DocTrace limits

Doctors can correct or withdraw a pending application from **Doctor access**. The screen shows the original verification method and submission time. When registry checks run, it also shows the latest attempt and any current match deadline. All times use India Standard Time.

![Pending fictional application with edit and withdrawal controls](https://github.com/BhargavaKandala/BayMax-V0.1/raw/main/docs/screens/doctor-application.png)

## Try it without a key

1. Start the [local preview](https://github.com/BhargavaKandala/BayMax-V0.1#try-it-on-windows) and choose **Doctor access**. Use a fictional number and the preview OTP.
2. Submit a fictional doctor, council and registration. Check the name and registration on **Awaiting review**. Pairing remains unavailable.
3. Select **Edit application**. Correct the registration, then select **Replace application**. The pending request stays intact until the replacement succeeds. A reviewer must use the new application ID.
4. Select **Withdraw application** and try **Cancel**. Repeat and confirm withdrawal. Future checks stop. A lookup already sent can finish, but its result cannot restore the withdrawn application. Withdrawal keeps the earlier submission on file.
5. Submit a fresh request if needed. An approved application cannot be edited or withdrawn through this flow. Contact the operator if verified details need correction.

## Enable live checks on the private pilot

Follow [Sprint 8 setup](Sprint-8.md) with a provider-issued key. Update the API, worker and app together before enabling DocTrace. The local preview always disables live checks.

- Under **Doctor access**, read the DocTrace notice. Review the council and registration number, then explicitly allow initial and repeat checks before submitting. Only those two fields are sent to DocTrace.
- Existing manual applications stay manual. To switch a pending request after activation, edit and replace it with fresh consent. Each replacement starts with consent off.
- A registry match still requires independent identity and phone checks. The [operator guide](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/README.md#automated-registry-checks) explains approval and rechecks. The elder must separately grant access to records.

## Check pilot usage

After starting the updated pilot once, open a second private PowerShell window in the repository root.

```powershell
.\setup-doctrace.ps1 -CheckOnly
.\start-firebase.ps1 -Review @('usage')
```

The first command checks public connectivity and local key availability. The second reads local counters without a lookup. Neither authenticates the key. Confirm the first authorized lookup using the provider response and application status.

| Reading | Meaning |
| --- | --- |
| Registry source | The configured method for new submissions. |
| Local attempts | Reservations in this database, including failed and interrupted attempts. |
| Last HTTP status | The latest reservation's HTTP status, or unknown if no response was recorded. |
| Lowest reported quota remaining | The smallest remaining balance reported by DocTrace. Unknown means no usable balance has been recorded. |
| Local guard | A local or provider limit can stop new calls. An open guard alone cannot establish that the key works. |

[DocTrace](https://doctrace.scangeni.us/) lists 100 pilot lookups and a limit of 60 requests per minute. BayMax applies these limits across processes using one database. Rechecks count. Attempts persist across restarts and key changes. If a limit is reached, check operator usage and the provider balance before continuing. Never publish credentials, application details or patient records.

## GitHub exercise

Open the [pilot tests](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/backend/tests/test_doctrace_pilot.py). Find the case where withdrawal happens while a response is in flight. In [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions/workflows/checks.yml), check the SQLite and Firebase emulator steps. The [local results](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md) also cover two concurrent requests competing for one remaining pilot lookup.

[Back to the project guide](Home.md)
