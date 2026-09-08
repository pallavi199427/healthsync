from __future__ import annotations

from functools import lru_cache

from cryptography.fernet import Fernet

from .settings import settings


@lru_cache(maxsize=1)
def _fernet() -> Fernet:
    return Fernet(settings.APP_ENCRYPTION_KEY.encode())


def encrypt(plaintext: str) -> str:
    return _fernet().encrypt(plaintext.encode()).decode()


def decrypt(ciphertext: str) -> str:
    return _fernet().decrypt(ciphertext.encode()).decode()
