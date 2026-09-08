"""Verification email for staff self-signup — copy/link-building lives here,
next to the feature that owns it, rather than inside the generic transport
in email_service.py (mirrors how payment_order_service.py builds its own
email copy rather than pushing domain content into the transport module)."""
from __future__ import annotations

import logging

from ..auth import create_email_verification_token
from ..settings import settings
from .email_service import send_email

logger = logging.getLogger(__name__)


def _verify_url(token: str) -> str:
    return f"{settings.frontend_base_url}/verify-email?token={token}"


async def send_verification_email(staff_id: int, email: str, full_name: str) -> bool:
    token = create_email_verification_token(staff_id, email)
    link = _verify_url(token)

    # Dev-testing fallback: the link is always recoverable from server logs,
    # independent of whether the real send below succeeds — never runs in
    # prod, so no verification links leak into prod logs.
    if settings.ENVIRONMENT != "prod":
        logger.info("Verification link for %s: %s", email, link)

    return await send_email(
        to=email,
        subject=f"Verify your email — {settings.COMPANY_NAME}",
        body=f"""
        <h2>Verify your email address</h2>
        <p>Hi {full_name},</p>
        <p>Thanks for signing up for {settings.COMPANY_NAME}. Please confirm your email address to continue:</p>
        <p><a href="{link}">Verify Email Address</a></p>
        <p>This link expires in 48 hours. If you didn't create this account, you can ignore this email.</p>
        <p><small>Support: {settings.SUPPORT_EMAIL}</small></p>
        """,
    )
