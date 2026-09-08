"""Tests for src.exceptions — exception hierarchy correctness."""
from __future__ import annotations

from src.exceptions import (
    HealthSyncError,
    ValidationError,
    AuthenticationError,
    AuthorizationError,
    NotFoundError,
    ExternalAPIError,
    ConflictError,
)


def test_base_defaults():
    e = HealthSyncError("boom")
    assert e.status_code == 500
    assert e.error_code == "internal_error"
    assert e.message == "boom"
    assert e.details == {}
    assert str(e) == "boom"


def test_details_passthrough():
    e = HealthSyncError("oops", details={"field": "email"})
    assert e.details == {"field": "email"}


def test_subclass_status_codes():
    cases = [
        (ValidationError, 422, "validation_error"),
        (AuthenticationError, 401, "authentication_error"),
        (AuthorizationError, 403, "authorization_error"),
        (NotFoundError, 404, "not_found"),
        (ExternalAPIError, 502, "external_api_error"),
        (ConflictError, 409, "conflict"),
    ]
    for cls, expected_status, expected_code in cases:
        e = cls("test")
        assert e.status_code == expected_status, f"{cls.__name__} status_code"
        assert e.error_code == expected_code, f"{cls.__name__} error_code"


def test_inheritance():
    e = NotFoundError("missing")
    assert isinstance(e, HealthSyncError)
    assert isinstance(e, Exception)
