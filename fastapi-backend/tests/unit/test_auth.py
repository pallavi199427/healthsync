"""Tests for src.auth — password hashing, JWT token lifecycle."""
from __future__ import annotations

import time

import pytest
from jose import jwt

from src.auth import (
    hash_password,
    verify_password,
    create_token,
    decode_token,
    _SECRET,
    _ALGORITHM,
)
from src.exceptions import AuthenticationError


# ── Password hashing ──────────────────────────────────────────────────

def test_hash_verify_roundtrip():
    plain = "S3cureP@ss!"
    hashed = hash_password(plain)
    assert hashed != plain
    assert verify_password(plain, hashed)


def test_wrong_password_rejected():
    hashed = hash_password("correct")
    assert not verify_password("wrong", hashed)


def test_hash_is_unique_per_call():
    h1 = hash_password("same")
    h2 = hash_password("same")
    assert h1 != h2  # different salts


# ── JWT tokens ─────────────────────────────────────────────────────────

def test_create_and_decode_token():
    token = create_token(staff_id=42, role="doctor")
    payload = decode_token(token)
    assert payload["sub"] == "42"
    assert payload["role"] == "doctor"
    assert "exp" in payload


def test_decode_invalid_token_raises():
    with pytest.raises(AuthenticationError, match="invalid_or_expired_token"):
        decode_token("not.a.valid.token")


def test_decode_expired_token_raises():
    # Create a token that expired 10 seconds ago
    payload = {"sub": "1", "role": "admin", "exp": int(time.time()) - 10}
    expired_token = jwt.encode(payload, _SECRET, algorithm=_ALGORITHM)
    with pytest.raises(AuthenticationError, match="invalid_or_expired_token"):
        decode_token(expired_token)


def test_decode_token_wrong_secret():
    payload = {"sub": "1", "role": "admin", "exp": int(time.time()) + 600}
    bad_token = jwt.encode(payload, "wrong-secret", algorithm=_ALGORITHM)
    with pytest.raises(AuthenticationError):
        decode_token(bad_token)
