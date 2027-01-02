import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1 import (
    appointments,
    auth,
    care_links,
    consultations,
    credentials,
    history,
    inbox,
    medications,
    prescriptions,
    profiles,
    renewals,
    sos,
    stock,
    sync,
    video,
    visit_documents,
    visits,
    vitals,
    weekly,
)
from app.core.config import settings
from app.core.db import create_local_tables, engine
from app.core.firebase import initialize
from app.workers.escalation_check import run


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize()
    await create_local_tables()
    task = asyncio.create_task(run()) if settings.worker_enabled else None
    try:
        yield
    finally:
        if task:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
        await engine.dispose()


app = FastAPI(title="BayMax", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["GET", "PATCH", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    # Exclude submitted values, including authentication secrets and medical data.
    return JSONResponse(
        status_code=422, content={"detail": [{"loc": e["loc"], "msg": e["msg"]} for e in exc.errors()]}
    )


@app.middleware("http")
async def no_store(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/health")
async def health():
    if settings.firebase_enabled:
        return {"status": "ok", "firebase_project": settings.firebase_project_id}
    return {"status": "ok"}


for module in (
    appointments,
    auth,
    profiles,
    renewals,
    care_links,
    consultations,
    medications,
    prescriptions,
    sync,
    inbox,
    sos,
    stock,
    history,
    weekly,
    video,
    visit_documents,
    visits,
    vitals,
    credentials,
):
    app.include_router(module.router, prefix="/api/v1")
