"""Tests for src.settings — configuration validation."""
from __future__ import annotations

import os

import pytest
from pydantic import ValidationError

from src.settings import Settings


def test_settings_loads_from_env():
    """Settings object should load successfully when JWT_SECRET is set."""
    # The current environment has JWT_SECRET set (loaded from .env),
    # so the module-level `settings` should have been created successfully.
    from src.settings import settings
    assert settings.JWT_SECRET  # non-empty


def test_missing_jwt_secret_raises():
    """Settings should refuse to instantiate without JWT_SECRET."""
    env_backup = os.environ.get("JWT_SECRET")
    try:
        os.environ.pop("JWT_SECRET", None)
        with pytest.raises(ValidationError):
            Settings(
                _env_file=None,  # don't read .env file
                DATABASE_URL="postgresql://localhost/test",
            )
    finally:
        if env_backup is not None:
            os.environ["JWT_SECRET"] = env_backup


def test_cors_origins_default():
    """Default CORS origins should include localhost dev server."""
    from src.settings import settings
    assert "http://localhost:5173" in settings.CORS_ALLOW_ORIGINS


def test_revival_base_url_dev():
    """revival_base_url property should return dev URL for dev environment."""
    from src.settings import settings
    if settings.ENVIRONMENT == "dev" and not settings.REVIVAL_API_BASE_URL:
        assert "dev" in settings.revival_base_url
