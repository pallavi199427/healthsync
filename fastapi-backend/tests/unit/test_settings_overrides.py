from __future__ import annotations

from src.settings import (
    EDITABLE_SETTINGS_KEYS,
    EDITABLE_SETTINGS_METADATA,
    apply_db_overrides,
    convert_setting_value,
    missing_email_verification_requirements,
    settings,
)


def test_editable_keys_and_metadata_match():
    assert set(EDITABLE_SETTINGS_METADATA.keys()) == EDITABLE_SETTINGS_KEYS


def test_convert_setting_value_types():
    assert convert_setting_value("COMPANY_NAME", "Acme") == "Acme"
    assert convert_setting_value("EMAIL_VERIFICATION_ENABLED", "true") is True
    assert convert_setting_value("EMAIL_VERIFICATION_ENABLED", "false") is False
    assert convert_setting_value("DEFAULT_BLOOD_TEST_SEQUENCE", "7") == 7


def test_apply_db_overrides_mutates_live_settings():
    original = settings.COMPANY_NAME
    try:
        apply_db_overrides({"COMPANY_NAME": "Overridden Co"})
        assert settings.COMPANY_NAME == "Overridden Co"
    finally:
        settings.COMPANY_NAME = original


def test_apply_db_overrides_skips_non_allowlisted_key():
    original = settings.DATABASE_URL
    apply_db_overrides({"DATABASE_URL": "postgresql://evil"})
    assert settings.DATABASE_URL == original


def test_missing_email_verification_requirements_reports_gaps(monkeypatch):
    monkeypatch.setattr(settings, "AWS_ACCESS_KEY_ID", "")
    monkeypatch.setattr(settings, "AWS_SECRET_ACCESS_KEY", "real")
    monkeypatch.setattr(settings, "FROM_EMAIL", "real@example.com")

    missing = missing_email_verification_requirements()
    assert missing == ["AWS_ACCESS_KEY_ID"]


def test_missing_email_verification_requirements_empty_when_configured(monkeypatch):
    monkeypatch.setattr(settings, "AWS_ACCESS_KEY_ID", "real-key")
    monkeypatch.setattr(settings, "AWS_SECRET_ACCESS_KEY", "real-secret")
    monkeypatch.setattr(settings, "FROM_EMAIL", "real@example.com")

    assert missing_email_verification_requirements() == []
