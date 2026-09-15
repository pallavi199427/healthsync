from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Header
from jose import JWTError, jwt
import bcrypt

from .exceptions import AuthenticationError
from .settings import settings

_SECRET = settings.JWT_SECRET
_ALGORITHM = "HS256"
_EXPIRE_MINUTES = settings.JWT_EXPIRE_MINUTES
_EMAIL_VERIFICATION_PURPOSE = "email_verification"
_EMAIL_VERIFICATION_EXPIRE_HOURS = 48
_CALL_TOKEN_PURPOSE = "video_call"
_CALL_TOKEN_EXPIRE_MINUTES = 2


def hash_password(plain: str) -> str:
    return bcrypt.hashpw(plain.encode(), bcrypt.gensalt()).decode()


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode(), hashed.encode())


def create_token(staff_id: int, role: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=_EXPIRE_MINUTES)
    payload = {"sub": str(staff_id), "role": role, "exp": expire}
    return jwt.encode(payload, _SECRET, algorithm=_ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, _SECRET, algorithms=[_ALGORITHM])
    except JWTError as e:
        raise AuthenticationError("invalid_or_expired_token") from e


def create_email_verification_token(staff_id: int, email: str) -> str:
    """
    Deliberately separate from create_token: a distinct claim shape (no
    `role`, a `purpose` claim, its own 48h expiry vs. login's 8h session
    tokens) so a verification link can't be replayed as a login token or
    vice versa — decode_email_verification_token checks `purpose` explicitly.
    """
    expire = datetime.now(timezone.utc) + timedelta(hours=_EMAIL_VERIFICATION_EXPIRE_HOURS)
    payload = {
        "sub": str(staff_id),
        "email": email,
        "purpose": _EMAIL_VERIFICATION_PURPOSE,
        "exp": expire,
    }
    return jwt.encode(payload, _SECRET, algorithm=_ALGORITHM)


def decode_email_verification_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, _SECRET, algorithms=[_ALGORITHM])
    except JWTError as e:
        raise AuthenticationError("invalid_or_expired_verification_token") from e
    if payload.get("purpose") != _EMAIL_VERIFICATION_PURPOSE:
        raise AuthenticationError("invalid_or_expired_verification_token")
    return payload


def create_call_token(staff_id: str, patient_id: str, role: str) -> str:
    """
    Deliberately separate from create_token: a distinct claim shape (a
    `purpose` claim, staff+patient binding, a 2-minute expiry vs. login's
    session-length tokens) so it can only ever authorize joining the one
    video call it was minted for — the signalling server (a separate Node
    service with no DB access) verifies this token instead of trusting a
    client-supplied doctorId/patientId in the request body.
    """
    expire = datetime.now(timezone.utc) + timedelta(minutes=_CALL_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(staff_id),
        "patient_id": str(patient_id),
        "role": role,
        "purpose": _CALL_TOKEN_PURPOSE,
        "exp": expire,
    }
    return jwt.encode(payload, _SECRET, algorithm=_ALGORITHM)


def require_staff(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise AuthenticationError("missing_auth_header")
    token = authorization.removeprefix("Bearer ")
    return decode_token(token)
