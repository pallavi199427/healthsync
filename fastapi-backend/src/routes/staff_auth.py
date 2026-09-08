from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request

import logging

from ..constants import api_path
from ..core.rate_limit import enforce_rate_limit
from ..exceptions import AuthenticationError, AuthorizationError, ConflictError
from ..repositories import StaffRepository, AuditLogRepository
from ..schemas.staff import (
    StaffSignupBody,
    StaffLoginBody,
    ResendVerificationBody,
    VerifyEmailResponse,
)
from ..auth import (
    hash_password,
    verify_password,
    create_token,
    decode_email_verification_token,
)
from ..services.staff_verification_email import send_verification_email
from ..settings import settings
from .deps import get_staff_repo, get_audit_log_repo

router = APIRouter(prefix=api_path("staff"), tags=["staff-auth"])
logger = logging.getLogger(__name__)

_LOGIN_MAX_ATTEMPTS = 10
_LOGIN_WINDOW_SECONDS = 300
_RESEND_VERIFICATION_MAX_ATTEMPTS = 3
_RESEND_VERIFICATION_WINDOW_SECONDS = 900


@router.post("/signup", status_code=201)
async def signup(
    body: StaffSignupBody,
    repo: StaffRepository = Depends(get_staff_repo),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    existing = await repo.get_staff_by_email(body.email)
    if existing:
        raise ConflictError("email_already_registered")

    pw_hash = hash_password(body.password)

    # While EMAIL_VERIFICATION_ENABLED is off (default, until SES is
    # configured), new accounts are auto-verified so the flow behaves exactly
    # like the approval-only design that already worked before this feature —
    # flipping the flag on later is a pure config change, not a code change.
    auto_verified_at = None if settings.EMAIL_VERIFICATION_ENABLED else datetime.now(timezone.utc)

    staff = await repo.create_staff(
        email=body.email,
        password_hash=pw_hash,
        full_name=body.full_name,
        role=body.role,
        is_active=False,
        email_verified_at=auto_verified_at,
    )

    await audit_repo.record(
        actor=f"email:{body.email.lower()}", action="signup.pending_approval",
        resource_type="staff", resource_id=staff["id"],
    )

    message = "Your account has been created and is awaiting approval by a program admin."
    if settings.EMAIL_VERIFICATION_ENABLED:
        sent = await send_verification_email(staff["id"], staff["email"], staff["full_name"])
        if not sent:
            logger.warning("Verification email failed to send for staff=%s", staff["id"])
        await audit_repo.record(
            actor=f"email:{body.email.lower()}", action="signup.verification_email_sent",
            resource_type="staff", resource_id=staff["id"],
        )
        message = (
            "Your account has been created. Please check your email to verify your "
            "address, then wait for a program admin to approve your account."
        )

    # No token — the account is inactive until a program_admin approves it via
    # PATCH /staff/{id}/status, so issuing a login token here would be misleading.
    return {
        "ok": True,
        "staff_id": staff["id"],
        "status": "pending_approval",
        "message": message,
    }


@router.post("/login")
async def login(
    body: StaffLoginBody,
    request: Request,
    repo: StaffRepository = Depends(get_staff_repo),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    client_ip = request.client.host if request.client else "unknown"
    await enforce_rate_limit(
        f"ratelimit:login:email:{body.email.lower()}", _LOGIN_MAX_ATTEMPTS, _LOGIN_WINDOW_SECONDS,
    )
    await enforce_rate_limit(
        f"ratelimit:login:ip:{client_ip}", _LOGIN_MAX_ATTEMPTS, _LOGIN_WINDOW_SECONDS,
    )

    staff = await repo.get_staff_by_email(body.email)
    if not staff or not verify_password(body.password, staff["password_hash"]):
        await audit_repo.record(
            actor=f"email:{body.email.lower()}", action="login.failed",
            resource_type="staff", ip_address=client_ip,
        )
        raise AuthenticationError("invalid_credentials")

    if staff["email_verified_at"] is None:
        await audit_repo.record(
            actor=f"staff:{staff['id']}:{staff['role']}", action="login.rejected_unverified",
            resource_type="staff", resource_id=staff["id"], ip_address=client_ip,
        )
        raise AuthorizationError("email_not_verified")

    if not staff["is_active"]:
        await audit_repo.record(
            actor=f"staff:{staff['id']}:{staff['role']}", action="login.rejected_inactive",
            resource_type="staff", resource_id=staff["id"], ip_address=client_ip,
        )
        raise AuthorizationError("account_inactive")

    await audit_repo.record(
        actor=f"staff:{staff['id']}:{staff['role']}", action="login.success",
        resource_type="staff", resource_id=staff["id"], ip_address=client_ip,
    )

    token = create_token(staff["id"], staff["role"])
    return {
        "token": token,
        "staff_id": staff["id"],
        "full_name": staff["full_name"],
        "email": staff["email"],
        "role": staff["role"],
    }


@router.get("/verify-email", response_model=VerifyEmailResponse)
async def verify_email(
    token: str,
    repo: StaffRepository = Depends(get_staff_repo),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    payload = decode_email_verification_token(token)
    staff_id = int(payload["sub"])

    staff = await repo.get_staff_by_id(staff_id)
    if not staff or payload.get("email") != staff["email"]:
        raise AuthenticationError("invalid_or_expired_verification_token")

    updated = await repo.set_email_verified(staff_id)
    if updated is None:
        # Already verified — idempotent success rather than an error, so a
        # re-click (or a corporate email-scanner prefetching the link) doesn't
        # show a confusing failure to someone who already completed this.
        return VerifyEmailResponse(ok=True, message="Email already verified.")

    await audit_repo.record(
        actor=f"email:{staff['email'].lower()}", action="email.verified",
        resource_type="staff", resource_id=staff_id,
    )
    return VerifyEmailResponse(
        ok=True, message="Email verified. A program admin will review your account shortly."
    )


@router.post("/resend-verification", response_model=VerifyEmailResponse)
async def resend_verification(
    body: ResendVerificationBody,
    request: Request,
    repo: StaffRepository = Depends(get_staff_repo),
):
    client_ip = request.client.host if request.client else "unknown"
    await enforce_rate_limit(
        f"ratelimit:resend-verification:email:{body.email.lower()}",
        _RESEND_VERIFICATION_MAX_ATTEMPTS, _RESEND_VERIFICATION_WINDOW_SECONDS,
    )
    await enforce_rate_limit(
        f"ratelimit:resend-verification:ip:{client_ip}",
        _RESEND_VERIFICATION_MAX_ATTEMPTS, _RESEND_VERIFICATION_WINDOW_SECONDS,
    )

    generic_response = VerifyEmailResponse(
        ok=True,
        message="If an account with that email exists and needs verification, a new email has been sent.",
    )

    if not settings.EMAIL_VERIFICATION_ENABLED:
        return generic_response

    staff = await repo.get_staff_by_email(body.email)
    if not staff or staff["email_verified_at"] is not None:
        # Never confirm/deny account existence or verification state.
        return generic_response

    await send_verification_email(staff["id"], staff["email"], staff["full_name"])
    return generic_response
