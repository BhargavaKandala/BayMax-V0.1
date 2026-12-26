# BayMax · Your personal healthcare companion

BayMax helps an elder remember medicines and keep family informed. Start with fictional data. The app can record an action while offline. An alert only says the server has no record yet. The family SOS feature requires a connection and a linked recipient. It cannot dispatch emergency services.

| Where to start | What you will do |
| --- | --- |
| [Sprint 2](Sprint-2.md) | Walk through a care circle, a missed reminder and a request for help. |
| [GitHub learning plan](GitHub-learning-plan.md) | Use the ten tabs of this repository to develop one small improvement. |
| [First local run](https://github.com/BhargavaKandala/BayMax-V0.1#try-it-on-windows) | Run the preview on Windows and create two fictional profiles. |
| [Firebase pilot](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/FIREBASE.md) | Verify phone sign-in and notification delivery on Android. |
| [Test results](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/CHECKS.md) | Separate automated coverage from tests that require two phones. |

## A five-minute walkthrough

1. Open [the preview](http://127.0.0.1:8082) after running `.\preview.ps1`. Use one browser window for an elder and one private window for a caretaker. Use sample names and different fictional Indian mobile numbers.
2. Add one fictional medicine and copy the elder's six-digit invite. The demo verification code is 123456. The invite is separate.
3. Join the care circle from the other window. Choose **Send gentle reminder** and check the elder window.
4. Tap the elder’s SOS button briefly to review the options. Choose **Send SOS without location**. On the caretaker dashboard, acknowledge it. Watch the elder’s status change, then end the request.

Use the [source tree](https://github.com/BhargavaKandala/BayMax-V0.1) for the code. The guide is also kept in [docs/wiki](https://github.com/BhargavaKandala/BayMax-V0.1/tree/main/docs/wiki) so edits can go through review.
