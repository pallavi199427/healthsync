from __future__ import annotations

import asyncio
import logging
from dataclasses import asdict, dataclass

import httpx

from ...settings import settings

logger = logging.getLogger(__name__)


@dataclass
class AppointmentNotification:
    appointment_id: str
    doctor_id: str
    patient_id: str
    date: str
    start_time: str
    end_time: str
    title: str


async def _post_webhook(event_type: str, payload: dict) -> None:
    """Fire-and-forget POST to the configured webhook URL. Never raises."""
    url = settings.NOTIFICATION_WEBHOOK_URL
    if not url:
        return
    try:
        async with httpx.AsyncClient(timeout=settings.NOTIFICATION_TIMEOUT_SECONDS) as client:
            await client.post(url, json={"event": event_type, **payload})
    except Exception as e:
        logger.warning("Notification webhook failed [%s]: %s", event_type, e)


async def notify_booking(n: AppointmentNotification) -> None:
    logger.info(
        "NOTIFY booking: appointment_id=%s patient_id=%s doctor_id=%s date=%s %s-%s",
        n.appointment_id, n.patient_id, n.doctor_id, n.date, n.start_time, n.end_time,
    )
    asyncio.create_task(_post_webhook("booking", asdict(n)))


async def notify_cancellation(n: AppointmentNotification) -> None:
    logger.info(
        "NOTIFY cancellation: appointment_id=%s patient_id=%s doctor_id=%s",
        n.appointment_id, n.patient_id, n.doctor_id,
    )
    asyncio.create_task(_post_webhook("cancellation", asdict(n)))


async def notify_reschedule(old: AppointmentNotification, new: AppointmentNotification) -> None:
    logger.info(
        "NOTIFY reschedule: appointment_id=%s patient_id=%s from=%s %s to=%s %s",
        old.appointment_id, old.patient_id, old.date, old.start_time, new.date, new.start_time,
    )
    asyncio.create_task(_post_webhook("reschedule", {"old": asdict(old), "new": asdict(new)}))


async def notify_reminder(n: AppointmentNotification) -> None:
    logger.info(
        "NOTIFY reminder: appointment_id=%s patient_id=%s date=%s %s",
        n.appointment_id, n.patient_id, n.date, n.start_time,
    )
    asyncio.create_task(_post_webhook("reminder", asdict(n)))
