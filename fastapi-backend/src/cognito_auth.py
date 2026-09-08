"""
Patient authentication via AWS Cognito.

Kept separate from auth.py (staff auth): that module is HS256/symmetric, signing and
verifying tokens with a secret this app owns. Cognito tokens are RS256/asymmetric,
verified against Cognito's own public JWKS — a different trust model, not a variant
of the existing one.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Literal, Optional

import httpx
from cachetools import TTLCache
from jose import JWTError, jwt

from .exceptions import AuthenticationError
from .settings import settings

logger = logging.getLogger(__name__)

_ALGORITHM = "RS256"

# Single-entry cache: one user pool, so one JWKS document to hold.
_jwks_cache: TTLCache = TTLCache(maxsize=1, ttl=settings.COGNITO_JWKS_CACHE_SECONDS)
_JWKS_CACHE_KEY = "jwks"


async def _fetch_jwks() -> list[dict]:
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(settings.cognito_jwks_url)
        response.raise_for_status()
        return response.json()["keys"]


async def _get_signing_key(kid: str) -> dict:
    keys = _jwks_cache.get(_JWKS_CACHE_KEY)
    if keys is not None:
        for key in keys:
            if key.get("kid") == kid:
                return key

    # Cache miss, or kid not found in the cached set (key rotation) — refetch once.
    try:
        keys = await _fetch_jwks()
    except (httpx.HTTPError, KeyError, ValueError) as e:
        logger.warning("Failed to fetch Cognito JWKS: %s", e)
        raise AuthenticationError("invalid_token") from e

    _jwks_cache[_JWKS_CACHE_KEY] = keys
    for key in keys:
        if key.get("kid") == kid:
            return key

    raise AuthenticationError("invalid_token_key")


async def verify_cognito_access_token(token: str) -> dict:
    """
    Verifies a Cognito access token's signature and claims. Deliberately verifies
    the ACCESS token, not the ID token — access tokens are the correct artifact for
    API authorization; ID tokens are for client-side identity/profile display.
    Raises AuthenticationError on any failure (bad signature, wrong pool/client,
    wrong token type, expired).
    """
    try:
        unverified_header = jwt.get_unverified_header(token)
    except JWTError as e:
        raise AuthenticationError("invalid_token") from e

    kid = unverified_header.get("kid")
    if not kid:
        raise AuthenticationError("invalid_token")

    signing_key = await _get_signing_key(kid)

    try:
        claims = jwt.decode(
            token,
            signing_key,
            algorithms=[_ALGORITHM],
            issuer=settings.cognito_issuer,
            options={"verify_aud": False},  # access tokens carry client_id, not aud
        )
    except JWTError as e:
        raise AuthenticationError("invalid_or_expired_token") from e

    if claims.get("token_use") != "access":
        raise AuthenticationError("invalid_token_use")
    if claims.get("client_id") != settings.COGNITO_APP_CLIENT_ID:
        raise AuthenticationError("invalid_token_audience")

    return claims


async def get_cognito_phone_number(access_token: str) -> str:
    """
    Fetches the caller's verified phone number via Cognito's userInfo endpoint.
    Access tokens don't reliably carry phone_number as a claim unless the app
    client's scopes are configured to include it — calling userInfo works
    regardless of that configuration, at the cost of one extra HTTP round trip
    per login (not per request — callers only need this on the verify-and-resolve
    path, not on every authenticated call).

    NOTE: userInfo is served from the user pool's hosted-UI DOMAIN
    (https://<your-domain>.auth.<region>.amazoncognito.com/oauth2/userInfo), which
    is a DIFFERENT host from settings.cognito_issuer (the cognito-idp.<region>
    .amazonaws.com/<pool-id> URL used for JWKS/iss verification). That domain isn't
    derivable from the pool ID/region alone — it's a separate value chosen when the
    pool's hosted UI domain is set up. Needs its own setting
    (e.g. COGNITO_DOMAIN) once the pool exists; left as a TODO/placeholder here
    since no pool has been created yet.
    """
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.cognito_domain}/oauth2/userInfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        response.raise_for_status()
        data = response.json()

    phone = data.get("phone_number")
    if not phone:
        raise AuthenticationError("no_phone_number_on_account")
    return phone


@dataclass(frozen=True)
class Actor:
    kind: Literal["staff", "patient"]
    id: str
    role: Optional[str] = None


def format_actor(actor: Actor) -> str:
    if actor.kind == "staff":
        return f"staff:{actor.id}:{actor.role or 'unknown'}"
    return f"self:{actor.id}"
