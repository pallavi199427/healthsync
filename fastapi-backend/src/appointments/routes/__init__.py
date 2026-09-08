from .appointments import router as appointments_router
from .availability import router as availability_router
from .calendars import router as calendars_router
from .upcoming import router as upcoming_router

__all__ = [
    "appointments_router",
    "availability_router",
    "calendars_router",
    "upcoming_router",
]
