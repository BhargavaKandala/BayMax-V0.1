"""Local-only preview. No Firebase, real SMS, or real patient data."""
import os
from pathlib import Path

import uvicorn
from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
os.environ.update(
    DOCTRACE_API_KEY="", DOCTOR_REGISTRY_FILE=os.getenv("BAYMAX_PREVIEW_REGISTRY", ""),
    DATABASE_URL="sqlite+aiosqlite:///./preview.db", DEV_OTP="123456",
    FIREBASE_ENABLED="false", CORS_ORIGINS="http://127.0.0.1:8082,http://localhost:8082"
)


class BrowserApp(StaticFiles):
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as exc:
            if exc.status_code != 404 or path.startswith("api") or "." in path:
                raise
            return await super().get_response("index.html", scope)


if __name__ == "__main__":
    from app.main import app

    app.mount("/", BrowserApp(directory=ROOT.parent / "mobile" / "dist", html=True))
    uvicorn.run(app, host="127.0.0.1", port=8082, access_log=False)
