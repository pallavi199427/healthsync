"""
Unified application settings — single source of truth for all configuration.

Environment selection:
  Set CREDENTIALS_DIR=credentials/dev  (or uat / prod) in the root .env,
  or export it as a shell/CI variable. The app then loads secrets from
  that folder's .env file automatically.
"""
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


_ROOT = Path(__file__).parent.parent

# The active credentials folder (e.g. "credentials/dev").
# Read from env before pydantic loads so we can use it to find the env file.
_CREDENTIALS_DIR = Path(os.environ.get("CREDENTIALS_DIR", "credentials/dev"))

# Load order: credentials/<env>/.env overrides root .env
_ENV_FILES = [
    str(_ROOT / ".env"),
    str(_ROOT / _CREDENTIALS_DIR / ".env"),
]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_ENV_FILES,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ── Environment ───────────────────────────────────────────────────
    ENVIRONMENT: str = "dev"
    CREDENTIALS_DIR: str = "credentials/dev"

    # ── Database ──────────────────────────────────────────────────────
    DATABASE_URL: str
    PGPOOL_MIN_SIZE: int = 5
    # 4 uvicorn workers (see healthsync-fastapi.service) each hold an independent
    # pool; at 50 this could reach 200 vs. the server's max_connections=100.
    # 20 keeps 4 workers well under that ceiling with headroom for CLI/admin use.
    PGPOOL_MAX_SIZE: int = 20
    PGPOOL_MAX_IDLE: int = 300
    PGPOOL_TIMEOUT: int = 30

    # ── Server ────────────────────────────────────────────────────────
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # ── JWT (staff auth) ─────────────────────────────────────────────
    JWT_SECRET: str           # No default — app refuses to start if missing
    JWT_EXPIRE_MINUTES: int = 480

    # ── App-level encryption (secrets stored at rest in Postgres) ──────
    # Encrypts values like the DB-stored Google Calendar credential (see
    # src/crypto.py, src/repositories/google_credentials_repo.py). Generate
    # with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
    # Lives only in .env/secrets manager — never stored in the DB itself,
    # same posture as JWT_SECRET. No default — refuses to start if missing.
    APP_ENCRYPTION_KEY: str

    # ── Cognito (patient auth) ───────────────────────────────────────
    COGNITO_USER_POOL_ID: str = ""
    COGNITO_REGION: str = ""             # falls back to AWS_REGION if blank
    COGNITO_APP_CLIENT_ID: str = ""
    COGNITO_JWKS_CACHE_SECONDS: int = 3600
    # Hosted-UI domain, e.g. "https://healthsync-patients.auth.ap-south-1.amazoncognito.com"
    # — a separate value from the pool/issuer, chosen when the domain is set up.
    COGNITO_DOMAIN: str = ""

    # ── CORS ──────────────────────────────────────────────────────────
    CORS_ALLOW_ORIGINS: list[str] = ["http://localhost:5173"]

    # ── Compute engine ────────────────────────────────────────────────
    COMPUTE_MODE_DEFAULT: str = "local_blocking"
    COMPUTE_AWAIT_MS_DEFAULT: int = 1500

    # ── Revival365 External API ───────────────────────────────────────
    REVIVAL_API_EMAIL: str = ""
    REVIVAL_API_PASSWORD: str = ""
    REVIVAL_API_TOKEN_CACHE_SECONDS: int = 840
    REVIVAL_API_BASE_URL: str = ""  # auto-resolved from ENVIRONMENT if blank

    # ── AWS S3 ────────────────────────────────────────────────────────
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    AWS_REGION: str = "ap-south-1"
    S3_BUCKET_NAME: str = ""

    # ── AI APIs ───────────────────────────────────────────────────────
    OPENAI_API_KEY: str = ""
    GOOGLE_API_KEY: str = ""
    VOICEGLUCO_OPENAI_MODEL: str = "gpt-5-chat-latest"
    VOICEGLUCO_GEMINI_MODEL: str = "gemini-2.5-flash"

    # ── Google Calendar ───────────────────────────────────────────────
    GOOGLE_SERVICE_ACCOUNT_JSON: str = ""
    GOOGLE_SERVICE_ACCOUNT_FILE: str = "credentials/dev/google-calendar.json"

    # ── Redis ─────────────────────────────────────────────────────────
    REDIS_URL: str = "redis://localhost:6379/0"
    BOOKING_LOCK_TTL_SECONDS: int = 10

    # ── Razorpay ──────────────────────────────────────────────────────
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_WEBHOOK_SECRET: str = ""

    # ── Email / SMTP ──────────────────────────────────────────────────
    SMTP_SERVER: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    FROM_EMAIL: str = "noreply@revival360.com"
    ADMIN_EMAIL: str = "admin@revival360.com"
    COMPANY_NAME: str = "Revival360"
    SUPPORT_EMAIL: str = "support@revival360.com"

    # ── Staff email verification ────────────────────────────────────────
    # Off by default: SES isn't configured yet. While False, staff signups
    # are auto-verified (no email sent) and behave exactly like the
    # approval-only flow that existed before this feature — flipping this on
    # is meant to be a pure config change once real SES credentials exist,
    # not a code change.
    EMAIL_VERIFICATION_ENABLED: bool = False
    FRONTEND_BASE_URL: str = ""  # auto-resolved from ENVIRONMENT if blank

    # ── Blood Test ────────────────────────────────────────────────────
    DEFAULT_BLOOD_TEST_VENDOR: str = "Thyrocare"
    DEFAULT_BLOOD_TEST_SEQUENCE: int = 1

    # ── Notifications ─────────────────────────────────────────────────
    NOTIFICATION_WEBHOOK_URL: str = ""
    NOTIFICATION_TIMEOUT_SECONDS: int = 5

    # ── Protocol Engine ───────────────────────────────────────────────
    API_PORT_8000_BASE: str = "http://localhost:8000"
    API_PORT_9001_BASE: str = "https://v2api.revival365ai.com:9001"
    USE_REAL_APIS: bool = True
    EXTERNAL_API_URL: str = ""   # defaults to API_PORT_8000_BASE if blank
    EXTERNAL_API_KEY: str = ""

    # ── Timezone ──────────────────────────────────────────────────────
    IST_TIMEZONE: str = "Asia/Kolkata"

    # ── Prod fail-fast validation ──────────────────────────────────────
    @model_validator(mode="after")
    def _check_required_for_prod(self) -> "Settings":
        if self.ENVIRONMENT == "prod":
            missing = [
                name for name in (
                    "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY",
                    "OPENAI_API_KEY", "S3_BUCKET_NAME",
                    "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET",
                    "SMTP_USER", "SMTP_PASSWORD",
                )
                if not getattr(self, name)
            ]
            if missing:
                raise ValueError(
                    f"Required env vars missing for prod: {', '.join(missing)}"
                )
        if self.EMAIL_VERIFICATION_ENABLED:
            # Flipping this flag on without real SES config would silently
            # send no verification emails and lock out every new signup with
            # no way to complete verification — fail fast instead.
            missing_for_verification = [
                name for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "FROM_EMAIL")
                if not getattr(self, name)
            ]
            if missing_for_verification:
                raise ValueError(
                    f"EMAIL_VERIFICATION_ENABLED is true but required env vars are missing: "
                    f"{', '.join(missing_for_verification)}"
                )
        if self.ENVIRONMENT != "prod":
            _logger = logging.getLogger(__name__)
            for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "OPENAI_API_KEY", "S3_BUCKET_NAME"):
                if not getattr(self, name):
                    _logger.warning("%s not set — related features will fail", name)
        return self

    # ── Derived properties ────────────────────────────────────────────
    @property
    def google_service_account_info(self) -> dict:
        """Returns parsed service account dict from env var or credentials file."""
        if self.GOOGLE_SERVICE_ACCOUNT_JSON:
            return json.loads(self.GOOGLE_SERVICE_ACCOUNT_JSON)
        # Resolve relative paths from the project root
        path = Path(self.GOOGLE_SERVICE_ACCOUNT_FILE)
        if not path.is_absolute():
            path = _ROOT / path
        if path.exists():
            return json.loads(path.read_text())
        raise ValueError(
            f"Google service account key not found at '{path}'. "
            "Set GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_FILE."
        )

    @property
    def cognito_issuer(self) -> str:
        region = self.COGNITO_REGION or self.AWS_REGION
        return f"https://cognito-idp.{region}.amazonaws.com/{self.COGNITO_USER_POOL_ID}"

    @property
    def cognito_jwks_url(self) -> str:
        return f"{self.cognito_issuer}/.well-known/jwks.json"

    @property
    def revival_base_url(self) -> str:
        if self.REVIVAL_API_BASE_URL:
            return self.REVIVAL_API_BASE_URL
        return {
            "dev": "https://api-dev.revival365ai.com",
            "uat": "https://api-uat.revival365ai.com",
            "prod": "https://api.revival365ai.com",
        }.get(self.ENVIRONMENT, "https://api-dev.revival365ai.com")

    @property
    def external_api_url(self) -> str:
        return self.EXTERNAL_API_URL or self.API_PORT_8000_BASE

    @property
    def frontend_base_url(self) -> str:
        if self.FRONTEND_BASE_URL:
            return self.FRONTEND_BASE_URL
        return {
            "dev": "http://localhost:3000",
            "uat": "https://uat.revival365ai.com",   # placeholder — confirm real hostname before deploying to uat
            "prod": "https://app.revival365ai.com",  # placeholder — confirm real hostname before deploying to prod
        }.get(self.ENVIRONMENT, "http://localhost:3000")


settings = Settings()


# ── Admin-editable settings (technical_admin dashboard) ─────────────────
# Deliberately small allowlist: every key here is (a) not a secret and
# (b) already read fresh from settings.X at its actual call sites, so a
# change here takes effect on the very next request — no restart, no code
# changes. This is the hard backstop against scope creep — the settings
# routes must reject any key not in this set, not just rely on the frontend
# only offering these fields.
EDITABLE_SETTINGS_KEYS: set[str] = {
    "COMPANY_NAME",
    "SUPPORT_EMAIL",
    "FROM_EMAIL",
    "ADMIN_EMAIL",
    "EMAIL_VERIFICATION_ENABLED",
    "FRONTEND_BASE_URL",
    "RAZORPAY_KEY_ID",
    "S3_BUCKET_NAME",
    "DEFAULT_BLOOD_TEST_VENDOR",
    "DEFAULT_BLOOD_TEST_SEQUENCE",
    "VOICEGLUCO_OPENAI_MODEL",
    "VOICEGLUCO_GEMINI_MODEL",
    "COGNITO_USER_POOL_ID",
    "COGNITO_REGION",
    "COGNITO_APP_CLIENT_ID",
}

# Display metadata for the technical_admin settings screen — (section, label,
# description) per key, grouped in display order. Kept alongside the
# allowlist since the two must always stay in sync (every key here must be in
# EDITABLE_SETTINGS_KEYS, and vice versa — enforced by a startup assertion
# below, not just convention).
EDITABLE_SETTINGS_METADATA: dict[str, dict[str, str]] = {
    "COMPANY_NAME": {
        "section": "Email & Branding",
        "label": "Company name",
        "description": "Name shown in emails and invoices.",
    },
    "SUPPORT_EMAIL": {
        "section": "Email & Branding",
        "label": "Support email",
        "description": "Support contact address shown in emails.",
    },
    "FROM_EMAIL": {
        "section": "Email & Branding",
        "label": "From email address",
        "description": "Sender address for outgoing email — must be verified in Amazon SES.",
    },
    "ADMIN_EMAIL": {
        "section": "Email & Branding",
        "label": "Admin notification email",
        "description": "Where internal payment-notification emails are sent.",
    },
    "EMAIL_VERIFICATION_ENABLED": {
        "section": "Feature Switches",
        "label": "Email verification",
        "description": "Require new staff signups to verify their email before approval.",
    },
    "FRONTEND_BASE_URL": {
        "section": "Feature Switches",
        "label": "Frontend website address",
        "description": "Used to build links inside emails (e.g. the verification link).",
    },
    "RAZORPAY_KEY_ID": {
        "section": "Payments & Storage",
        "label": "Razorpay Key ID",
        "description": "Public-facing payment identifier (not the secret key).",
    },
    "S3_BUCKET_NAME": {
        "section": "Payments & Storage",
        "label": "S3 bucket name",
        "description": "Storage bucket new file uploads go to. Does not move existing files.",
    },
    "DEFAULT_BLOOD_TEST_VENDOR": {
        "section": "Payments & Storage",
        "label": "Default blood test vendor",
        "description": "Default lab vendor used when a blood test is ordered.",
    },
    "DEFAULT_BLOOD_TEST_SEQUENCE": {
        "section": "Payments & Storage",
        "label": "Default blood test sequence",
        "description": "Default sequence number for blood test orders.",
    },
    "VOICEGLUCO_OPENAI_MODEL": {
        "section": "AI Models",
        "label": "OpenAI model",
        "description": "Which OpenAI model powers the voice/AI feature.",
    },
    "VOICEGLUCO_GEMINI_MODEL": {
        "section": "AI Models",
        "label": "Gemini model",
        "description": "Which Gemini model powers the voice/AI feature.",
    },
    "COGNITO_USER_POOL_ID": {
        "section": "Cognito (Patient Login)",
        "label": "User pool ID",
        "description": "Which AWS Cognito pool patient logins check against.",
    },
    "COGNITO_REGION": {
        "section": "Cognito (Patient Login)",
        "label": "Region",
        "description": "AWS region the Cognito pool lives in.",
    },
    "COGNITO_APP_CLIENT_ID": {
        "section": "Cognito (Patient Login)",
        "label": "App client ID",
        "description": "The registered app client for the Cognito pool.",
    },
}

if set(EDITABLE_SETTINGS_METADATA.keys()) != EDITABLE_SETTINGS_KEYS:
    raise AssertionError(
        "EDITABLE_SETTINGS_METADATA and EDITABLE_SETTINGS_KEYS have drifted apart — "
        "every editable key must have display metadata, and vice versa."
    )


def convert_setting_value(key: str, raw_value: str) -> object:
    """
    Converts a value stored as text in app_settings back to the type
    Settings declares for that field (bool/int/str), using the same field
    annotation Pydantic already validated at startup.
    """
    field = Settings.model_fields[key]
    annotation = field.annotation
    if annotation is bool:
        return raw_value.strip().lower() in ("true", "1", "yes", "on")
    if annotation is int:
        return int(raw_value)
    return raw_value


def apply_db_overrides(rows: dict[str, str]) -> None:
    """
    Overlays app_settings rows onto the live `settings` singleton — .env
    values are the defaults, these rows are the override layer on top,
    exactly like .env already overrides the hardcoded class defaults.
    Called once at startup (after the rows are loaded from the DB) and again
    on every successful admin save, so a change is live immediately with no
    restart needed.
    """
    for key, raw_value in rows.items():
        if key not in EDITABLE_SETTINGS_KEYS:
            # Defensive: a row here that isn't on the current allowlist
            # (e.g. left over from a since-removed field) is skipped, not
            # applied — the allowlist is the source of truth, not this table.
            continue
        setattr(settings, key, convert_setting_value(key, raw_value))


def missing_email_verification_requirements() -> list[str]:
    """
    The same required-fields check _check_required_for_prod runs once at
    startup for EMAIL_VERIFICATION_ENABLED, exposed as a reusable function so
    the settings-update route can re-run it against the *resulting* state
    before accepting a save that turns the flag on — otherwise an admin could
    enable it via the settings screen without SES configured and silently
    lock out every new signup, the exact failure mode this check exists to
    prevent at startup.
    """
    return [
        name for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "FROM_EMAIL")
        if not getattr(settings, name)
    ]
