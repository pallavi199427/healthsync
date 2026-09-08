"""
Typed exception hierarchy for HealthSync.

All route/service code should raise these instead of raw HTTPException.
Global handlers in app.py convert them to a uniform JSON envelope:

    {"error": "<error_code>", "message": "<human text>", "details": {…}}
"""
from __future__ import annotations


class HealthSyncError(Exception):
    """Base for all application-level errors."""

    status_code: int = 500
    error_code: str = "internal_error"

    def __init__(self, message: str, details: dict | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or {}


class ValidationError(HealthSyncError):
    status_code = 422
    error_code = "validation_error"


class AuthenticationError(HealthSyncError):
    status_code = 401
    error_code = "authentication_error"


class AuthorizationError(HealthSyncError):
    status_code = 403
    error_code = "authorization_error"


class RateLimitedError(HealthSyncError):
    status_code = 429
    error_code = "rate_limited"


class NotFoundError(HealthSyncError):
    status_code = 404
    error_code = "not_found"


class ExternalAPIError(HealthSyncError):
    status_code = 502
    error_code = "external_api_error"


class ConflictError(HealthSyncError):
    status_code = 409
    error_code = "conflict"


class PayloadTooLargeError(HealthSyncError):
    status_code = 413
    error_code = "payload_too_large"


class UnsupportedMediaTypeError(HealthSyncError):
    status_code = 415
    error_code = "unsupported_media_type"


class InternalServerError(HealthSyncError):
    status_code = 500
    error_code = "internal_error"


# ── Appointment-specific exceptions ──────────────────────────────────────────

class SlotUnavailableError(HealthSyncError):
    status_code = 409
    error_code = "slot_unavailable"


class PastDateError(HealthSyncError):
    status_code = 400
    error_code = "past_date"


class CalendarNotFoundError(HealthSyncError):
    status_code = 404
    error_code = "calendar_not_found"


class DoctorNotFoundError(HealthSyncError):
    status_code = 404
    error_code = "doctor_not_found"


class GoogleAPIError(HealthSyncError):
    status_code = 502
    error_code = "google_api_error"


class LockAcquisitionError(HealthSyncError):
    status_code = 503
    error_code = "lock_acquisition_failed"


class RefundNotAvailableError(HealthSyncError):
    """Refund endpoint contract exists but no payment gateway refund integration is wired up yet."""
    status_code = 501
    error_code = "refund_not_available"
