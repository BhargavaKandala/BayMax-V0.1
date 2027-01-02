# Remote video pilot

Sprint 21 includes a deployment template and a repeatable local test. The supplied APKs target loopback. The test uses fictional accounts and temporary keys. No public service has been provisioned. Keep real medical information out of this pilot.

## Repeat the no-cost check

Install the [backend development and Firebase requirements](../backend/README.md), the mobile dependencies, Chrome, and coturn on Linux or Ubuntu under WSL on Windows. Use Python 3.11 or newer. The test uses `cryptography` from the Firebase dependencies, `timeout`, and `setpriv` when the Ubuntu user is root. Windows uses the WSL distribution named Ubuntu.

1. From the repository root, build the [local preview](../README.md#try-it-on-windows) with `.\preview.ps1 -Rebuild`. The relay test uses the exported `mobile/dist` assets.
2. Run `.\backend\.venv\Scripts\python.exe backend/check_relay.py` on Windows or `backend/.venv/bin/python backend/check_relay.py` on Linux. An extracted Ubuntu coturn package can be used by setting `MS_COTURN_ROOT` to its Linux root directory and including that variable in `WSLENV` on Windows.
3. Look for six lines reporting **TURN both ways and private summary passed**. The test requires free loopback ports 8443 and 34790 plus UDP 49080–49100. On WSL, localhost forwarding must work. It creates a separate SQLite database, a temporary local certificate pinned for the test browser, and a temporary shared secret. No operating-system trust store is modified.
4. The [browser test](../mobile/tests/appointments.cjs) requires a selected relay candidate at both ends and positive byte counts in both directions. It also verifies moving video, an audio track, screen sharing controls and the doctor-to-elder summary flow. The test exercises TURN over TCP with HTTPS signaling. It does not verify public TLS termination, a cellular path, hardware capture or physical alerts.

Never deploy the test server, development OTP, test relay helper or preview bundle. The test relay only listens on loopback and explicitly permits local peers.

## Future hosted setup

Use hosts authorized for this purpose. This template assumes a single relay with a directly assigned public IPv4 address and separate DNS names for signaling and media. Hosting and traffic may incur costs. Leave these steps for an approved deployment.

1. Supply a PostgreSQL database and Firebase Application Default Credentials to the API process. Use a protected database connection. Keep the same repository layout for `backend/app/video` and `mobile/src/i18n`. Install `backend/requirements-firebase.txt`. Set `DATABASE_URL` with the `postgresql+asyncpg` driver and run `python -m alembic upgrade head` from `backend` after preparing a backup.
2. Prepare a private copy of [the coturn template](turnserver.conf.example) outside Git. Replace the example realm, all three IPv4 values, certificate paths and secret. Configure a current, patched [coturn](https://github.com/coturn/coturn/wiki/turnserver) release with a valid certificate for the relay name. Use an independent, randomly generated secret of at least 32 bytes. Restrict the file to the service account. Permit UDP 3478, TCP 5349 and UDP 49160–49259 as needed. The example restricts peer addresses to the relay itself because both clients use that one relay. Review peer and network rules before adapting for NAT, IPv6 or multiple relays.
3. Supply these environment values to the API. Use independent private values for `JWT_SECRET` and `VIDEO_TURN_SECRET`. Only the latter matches coturn's `static-auth-secret`. Leave `DEV_OTP` and `FIREBASE_AUTH_EMULATOR_HOST` unset. Neither secret belongs in the app, repository or proxy logs.

```dotenv
BAYMAX_API_HOST=api.example.org
FIREBASE_ENABLED=true
FIREBASE_PROJECT_ID=baymax-3a087
WORKER_ENABLED=true
CORS_ORIGINS=
VIDEO_TURN_URL=turn:relay.example.org:3478?transport=udp
VIDEO_TURN_FALLBACK=turns:relay.example.org:5349?transport=tcp
```

4. Run `python remote.py` from `backend`. This single-worker entry point binds to 127.0.0.1 port 8084. Run [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) on the same host with `BAYMAX_API_HOST` set. Validate the [Caddyfile](Caddyfile) with `caddy validate --config deploy/Caddyfile --adapter caddyfile` from the project root. Serve HTTPS publicly only through the proxy. Never expose the loopback port. Keep request bodies, tokens, call descriptions and private notes out of logs. Add rate limits and review retention, access, consent and incident procedures before wider use.
5. Verify `https://api.example.org/health` at your actual hostname. Build a new Android pilot with `.\build-android.ps1 -FirebaseConfig <private-config-path> -ApiUrl https://api.example.org/api/v1`. Use two authorized test accounts and separate phones. Confirm the relay status and two-way media on Wi-Fi and cellular, then test again with UDP blocked. Stop the relay in a test environment and confirm the clients report failure without a direct connection. Check cancellation, expiry and summary removal.

The [TURN service](https://webrtc.org/getting-started/turn-server) carries WebRTC traffic. The API issues expiring credentials and keeps signaling in memory. The fallback URL is offered alongside the primary route. It uses the same secret. API restart ends active sessions. Bookings and shared notes persist in PostgreSQL. Switching back to local testing requires the original loopback APK and its matching API.
