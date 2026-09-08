# config package — re-export settings constants for backwards compatibility
from ..settings import settings  # noqa: F401

DATABASE_URL = settings.DATABASE_URL
COMPUTE_MODE_DEFAULT = settings.COMPUTE_MODE_DEFAULT
COMPUTE_AWAIT_MS_DEFAULT = settings.COMPUTE_AWAIT_MS_DEFAULT
HOST = settings.HOST
PORT = settings.PORT
ENVIRONMENT = settings.ENVIRONMENT

REVIVAL_API_BASE_URL = settings.revival_base_url
REVIVAL_API_EMAIL = settings.REVIVAL_API_EMAIL
REVIVAL_API_PASSWORD = settings.REVIVAL_API_PASSWORD
REVIVAL_API_TOKEN_CACHE_SECONDS = settings.REVIVAL_API_TOKEN_CACHE_SECONDS
