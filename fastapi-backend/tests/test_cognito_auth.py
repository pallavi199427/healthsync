from __future__ import annotations

import time
from unittest.mock import AsyncMock, patch

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jose import jwk, jwt

from src import cognito_auth
from src.exceptions import AuthenticationError
from src.settings import settings

_KID = "test-kid-1"
_ISSUER = f"https://cognito-idp.{settings.AWS_REGION}.amazonaws.com/test-pool"
_CLIENT_ID = "test-client-id"


@pytest.fixture(autouse=True)
def _cognito_settings(monkeypatch):
    monkeypatch.setattr(settings, "COGNITO_USER_POOL_ID", "test-pool")
    monkeypatch.setattr(settings, "COGNITO_APP_CLIENT_ID", _CLIENT_ID)
    monkeypatch.setattr(settings, "COGNITO_REGION", settings.AWS_REGION)
    cognito_auth._jwks_cache.clear()
    yield
    cognito_auth._jwks_cache.clear()


@pytest.fixture
def keypair():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    priv_pem = key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode()
    pub_pem = key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode()
    return priv_pem, pub_pem


@pytest.fixture
def jwks(keypair):
    _, pub_pem = keypair
    public_jwk = jwk.construct(pub_pem, algorithm="RS256").to_dict()
    public_jwk["kid"] = _KID
    public_jwk["use"] = "sig"
    return [public_jwk]


def make_token(keypair, *, overrides: dict | None = None, kid: str = _KID) -> str:
    priv_pem, _ = keypair
    claims = {
        "sub": "cognito-sub-abc123",
        "client_id": _CLIENT_ID,
        "token_use": "access",
        "iss": _ISSUER,
        "exp": int(time.time()) + 300,
    }
    claims.update(overrides or {})
    return jwt.encode(claims, priv_pem, algorithm="RS256", headers={"kid": kid})


def _mock_jwks_fetch(jwks):
    return patch.object(cognito_auth, "_fetch_jwks", AsyncMock(return_value=jwks))


@pytest.mark.asyncio
async def test_valid_token_resolves(keypair, jwks):
    token = make_token(keypair)
    with _mock_jwks_fetch(jwks):
        claims = await cognito_auth.verify_cognito_access_token(token)
    assert claims["sub"] == "cognito-sub-abc123"


@pytest.mark.asyncio
async def test_wrong_client_id_rejected(keypair, jwks):
    token = make_token(keypair, overrides={"client_id": "some-other-client"})
    with _mock_jwks_fetch(jwks):
        with pytest.raises(AuthenticationError):
            await cognito_auth.verify_cognito_access_token(token)


@pytest.mark.asyncio
async def test_wrong_issuer_rejected(keypair, jwks):
    token = make_token(keypair, overrides={"iss": "https://cognito-idp.us-east-1.amazonaws.com/other-pool"})
    with _mock_jwks_fetch(jwks):
        with pytest.raises(AuthenticationError):
            await cognito_auth.verify_cognito_access_token(token)


@pytest.mark.asyncio
async def test_id_token_use_rejected(keypair, jwks):
    token = make_token(keypair, overrides={"token_use": "id"})
    with _mock_jwks_fetch(jwks):
        with pytest.raises(AuthenticationError):
            await cognito_auth.verify_cognito_access_token(token)


@pytest.mark.asyncio
async def test_expired_token_rejected(keypair, jwks):
    token = make_token(keypair, overrides={"exp": int(time.time()) - 60})
    with _mock_jwks_fetch(jwks):
        with pytest.raises(AuthenticationError):
            await cognito_auth.verify_cognito_access_token(token)


@pytest.mark.asyncio
async def test_unknown_kid_triggers_one_refetch_then_fails(keypair, jwks):
    token = make_token(keypair, kid="unknown-kid")
    fetch_mock = AsyncMock(return_value=jwks)
    with patch.object(cognito_auth, "_fetch_jwks", fetch_mock):
        with pytest.raises(AuthenticationError):
            await cognito_auth.verify_cognito_access_token(token)
    assert fetch_mock.call_count == 1


@pytest.mark.asyncio
async def test_jwks_cache_avoids_refetch_within_ttl(keypair, jwks):
    token = make_token(keypair)
    fetch_mock = AsyncMock(return_value=jwks)
    with patch.object(cognito_auth, "_fetch_jwks", fetch_mock):
        await cognito_auth.verify_cognito_access_token(token)
        await cognito_auth.verify_cognito_access_token(token)
    assert fetch_mock.call_count == 1
