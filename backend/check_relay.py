"""Local Chrome + coturn integration test. Run from the repository root, never a hosted server."""

import asyncio
import base64
import hashlib
import ipaddress
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa


def certificate(directory):
    now = datetime.now(UTC)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "BayMax local test")])
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .serial_number(x509.random_serial_number())
        .public_key(key.public_key())
        .not_valid_before(now - timedelta(minutes=2))
        .not_valid_after(now + timedelta(hours=1))
        .add_extension(
            x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]),
            critical=False,
        )
        .sign(key, hashes.SHA256())
    )
    (directory / "server.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    (directory / "server.key").write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
        )
    )
    spki = key.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    return base64.b64encode(hashlib.sha256(spki).digest()).decode()


def serve():
    import uvicorn
    from starlette.staticfiles import StaticFiles

    from app.main import app

    app.mount("/", StaticFiles(directory="mobile/dist", html=True))
    folder = Path(os.environ["MS_LOCAL_TEST_DIR"])
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=8443,
        access_log=False,
        proxy_headers=False,
        ssl_keyfile=str(folder / "server.key"),
        ssl_certfile=str(folder / "server.crt"),
    )
    # The Windows proactor logs connection resets when test browsers dispose TLS tabs.
    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        runner.run(uvicorn.Server(config).serve())


def main():
    if not Path("mobile/dist/index.html").exists():
        raise SystemExit("Build the local preview first")
    with tempfile.TemporaryDirectory(prefix="baymax-relay-") as tmp:
        folder = Path(tmp)
        pin = certificate(folder)
        secret = secrets.token_hex(32)
        env = dict(
            os.environ,
            VIDEO_TURN_SECRET=secret,
            VIDEO_TURN_URL="turn:127.0.0.1:34790?transport=tcp",
            VIDEO_TURN_FALLBACK="",
            DOCTRACE_API_KEY="",
            DOCTOR_REGISTRY_FILE="",
            FIREBASE_ENABLED="false",
            DEV_OTP="123456",
            WORKER_ENABLED="false",
            JWT_SECRET=secrets.token_urlsafe(48),
            MS_LOCAL_TEST_DIR=tmp,
            DATABASE_URL="sqlite+aiosqlite:///" + (folder / "relay.db").as_posix(),
        )
        # The helper accepts the ephemeral secret on stdin and listens on loopback only.
        command = ["sh", "backend/local-turn.sh"]
        if os.name == "nt":
            command = ["wsl.exe", "-d", "Ubuntu", "--exec", *command]
        relay = subprocess.Popen(command, stdin=subprocess.PIPE)
        server = None
        try:
            relay.stdin.write((secret + "\n").encode())
            relay.stdin.flush()
            server = subprocess.Popen([sys.executable, __file__, "serve"], env=env)
            for port, process in [(34790, relay), (8443, server)]:
                for _ in range(30):
                    if process.poll() is not None:
                        raise RuntimeError(f"Test process failed on port {port}")
                    try:
                        with socket.create_connection(("127.0.0.1", port), timeout=1):
                            break
                    except OSError:
                        time.sleep(0.3)
                else:
                    raise RuntimeError(f"Test service unavailable on port {port}")
            client = dict(
                os.environ,
                MS_RELAY_PIN=pin,
                MS_LOCAL_TEST_DIR=tmp,
                NODE_EXTRA_CA_CERTS=str(folder / "server.crt"),
            )
            subprocess.run(
                ["node", "mobile/tests/appointments.cjs"], check=True, env=client, timeout=320
            )
        finally:
            if server is not None:
                server.terminate()
                server.wait(timeout=10)
            relay.stdin.close()
            try:
                relay.wait(timeout=10)
            except subprocess.TimeoutExpired:
                relay.terminate()


if __name__ == "__main__":
    if sys.argv[1:] == ["serve"]:
        serve()
    else:
        main()
