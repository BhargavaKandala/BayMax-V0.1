"""Opt-in local adapter. Never start from a deployed API or pass proofs on command lines."""

import json
import subprocess
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[3] / "firebase" / "pilot.cjs"


def run(action: str, **data: str) -> dict:
    try:
        result = subprocess.run(
            ["node.exe", str(SCRIPT)],
            input=json.dumps({"action": action, **data}),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=15,
            check=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        response = json.loads(result.stdout)
        if isinstance(response, dict):
            return response
    except (OSError, subprocess.SubprocessError, ValueError):
        pass
    return {"status": "unavailable"}
