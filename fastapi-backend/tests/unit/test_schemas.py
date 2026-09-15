"""Tests for Pydantic schemas — validation rules."""
from __future__ import annotations

from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from src.schemas.health import UploadSample, UploadBody
from src.schemas.users import ProfileUpsertBody, CreateUserBody
from src.schemas.devices import DeviceUpsertBody


# ── UploadSample ──────────────────────────────────────────────────────

def test_upload_sample_valid():
    s = UploadSample(
        type="heartRate",
        start=datetime(2025, 3, 1, 12, 0, 0, tzinfo=timezone.utc),
        value=72.0,
    )
    assert s.type == "heartRate"
    assert s.value == 72.0


def test_upload_sample_unsupported_type():
    with pytest.raises(ValidationError, match="unsupported_type"):
        UploadSample(
            type="invalidStream",
            start=datetime(2025, 3, 1, tzinfo=timezone.utc),
            value=1.0,
        )


def test_upload_sample_sleep_prefix_valid():
    s = UploadSample(
        type="sleep.segment.deep",
        start=datetime(2025, 3, 1, tzinfo=timezone.utc),
        value=1.0,
    )
    assert s.type == "sleep.segment.deep"


def test_upload_sample_extra_field_forbidden():
    with pytest.raises(ValidationError):
        UploadSample(
            type="heartRate",
            start=datetime(2025, 3, 1, tzinfo=timezone.utc),
            value=72.0,
            extraField="not allowed",
        )


def test_upload_body_empty_samples():
    with pytest.raises(ValidationError):
        UploadBody(samples=[])


# ── ProfileUpsertBody ────────────────────────────────────────────────

def test_profile_valid_dob():
    p = ProfileUpsertBody(dob="1990-05-15")
    assert p.dob == "1990-05-15"


def test_profile_invalid_dob():
    with pytest.raises(ValidationError, match="YYYY-MM-DD"):
        ProfileUpsertBody(dob="15/05/1990")


def test_profile_height_weight_bounds():
    with pytest.raises(ValidationError):
        ProfileUpsertBody(heightCm=-1)

    with pytest.raises(ValidationError):
        ProfileUpsertBody(weightKg=700)


# ── CreateUserBody ───────────────────────────────────────────────────

def test_create_user_body_optional_fields():
    u = CreateUserBody()
    assert u.id is None
    assert u.external_id is None


# ── DeviceUpsertBody ─────────────────────────────────────────────────

def test_device_upsert_valid():
    d = DeviceUpsertBody(
        tag_id="CGM-1234",
        device_type="CGM",
        sst=1729245600,
    )
    assert d.tag_id == "CGM-1234"


def test_device_upsert_missing_required():
    with pytest.raises(ValidationError):
        DeviceUpsertBody(tag_id="x")  # missing device_type and sst
