"""
Application configuration — thin re-export layer over settings.

Modules that already import from config.py (revival_api.py, health.py,
nutrition.py) continue to work unchanged. All values now come from the
unified Settings instance.
"""
from .settings import settings

DATABASE_URL = settings.DATABASE_URL
COMPUTE_MODE_DEFAULT = settings.COMPUTE_MODE_DEFAULT
COMPUTE_AWAIT_MS_DEFAULT = settings.COMPUTE_AWAIT_MS_DEFAULT
HOST = settings.HOST
PORT = settings.PORT
ENVIRONMENT = settings.ENVIRONMENT

# Revival365 External API
REVIVAL_API_BASE_URL = settings.revival_base_url
REVIVAL_API_EMAIL = settings.REVIVAL_API_EMAIL
REVIVAL_API_PASSWORD = settings.REVIVAL_API_PASSWORD
REVIVAL_API_TOKEN_CACHE_SECONDS = settings.REVIVAL_API_TOKEN_CACHE_SECONDS
