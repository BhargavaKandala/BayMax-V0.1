import os
from datetime import UTC, datetime
from secrets import token_urlsafe
from typing import Self
from zoneinfo import ZoneInfo

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

IST = ZoneInfo("Asia/Kolkata")


def utcnow() -> datetime:
    return datetime.now(UTC)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)
    database_url: str = "sqlite+aiosqlite:///./medsociete.db"
    jwt_secret: SecretStr | None = Field(default=None, min_length=32)
    dev_otp: str | None = Field(default=None, pattern="^[0-9]{6}$")
    firebase_enabled: bool = False
    firebase_project_id: str | None = Field(default=None, pattern=r"^[a-z][a-z0-9-]{4,28}[a-z0-9]$")
    worker_enabled: bool = True
    video_turn_url: str = Field(
        default="", pattern=r"^(?:turns?:[a-zA-Z0-9.\-]+:[0-9]{1,5}(?:\?transport=(?:udp|tcp))?)?$"
    )
    video_turn_secret: SecretStr | None = None
    video_turn_fallback: str = Field(
        default="", pattern=r"^(?:turns:[a-zA-Z0-9.\-]+:[0-9]{1,5}\?transport=tcp)?$"
    )
    doctor_registry_file: str = ""
    doctrace_api_key: SecretStr | None = None
    doctrace_max_attempts: int = Field(default=100, ge=0, le=100)
    token_hours: int = Field(default=24 * 7, ge=1, le=24 * 30)
    cors_origins: str = (
        "http://localhost:8081,http://127.0.0.1:8081,http://localhost:8082,http://127.0.0.1:8082"
    )

    @model_validator(mode="after")
    def check_mode(self) -> Self:
        if self.video_turn_fallback and not self.video_turn_url:
            raise ValueError("A fallback relay needs VIDEO_TURN_URL")
        for url in (self.video_turn_url, self.video_turn_fallback):
            if url and not 1 <= int(url.split("?")[0].split(":")[-1]) <= 65535:
                raise ValueError("Invalid relay port")
        if bool(self.video_turn_url) != bool(
            self.video_turn_secret and self.video_turn_secret.get_secret_value()
        ):
            raise ValueError("Configure both VIDEO_TURN_URL and VIDEO_TURN_SECRET or neither")
        if self.doctor_registry_file and self.doctrace_api_key:
            raise ValueError("Configure one doctor registry source")
        if self.dev_otp and self.doctrace_api_key:
            raise ValueError("Live registry access is disabled for local OTP sessions")
        if self.firebase_enabled:
            if not self.firebase_project_id or self.firebase_project_id.startswith("demo-"):
                raise ValueError("Supply the live FIREBASE_PROJECT_ID")
            if os.environ.get("FIREBASE_AUTH_EMULATOR_HOST"):
                raise ValueError("Unset FIREBASE_AUTH_EMULATOR_HOST before enabling live sign-in")
        if self.dev_otp and (
            self.firebase_enabled or not self.database_url.startswith("sqlite+aiosqlite:")
        ):
            raise ValueError("DEV_OTP is for isolated local SQLite development only")
        if self.jwt_secret is None:
            if self.firebase_enabled or not self.database_url.startswith("sqlite+aiosqlite:"):
                raise ValueError("Configure JWT_SECRET with at least 32 random characters")
            self.jwt_secret = SecretStr(token_urlsafe(48))
        return self


settings = Settings()
