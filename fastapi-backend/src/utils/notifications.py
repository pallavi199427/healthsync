from __future__ import annotations

import logging
from dataclasses import dataclass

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


async def notify_booking(notification: AppointmentNotification) -> None:
    """Stub: implement SMS/email/push when ready."""
    logger.info(
        "NOTIFY booking: appointment_id=%s patient_id=%s doctor_id=%s date=%s %s-%s",
        notification.appointment_id,
        notification.patient_id,
        notification.doctor_id,
        notification.date,
        notification.start_time,
        notification.end_time,
    )


async def notify_cancellation(notification: AppointmentNotification) -> None:
    """Stub: implement SMS/email/push when ready."""
    logger.info(
        "NOTIFY cancellation: appointment_id=%s patient_id=%s doctor_id=%s",
        notification.appointment_id,
        notification.patient_id,
        notification.doctor_id,
    )


async def notify_reschedule(
    old: AppointmentNotification,
    new: AppointmentNotification,
) -> None:
    """Stub: implement SMS/email/push when ready."""
    logger.info(
        "NOTIFY reschedule: appointment_id=%s patient_id=%s from=%s %s to=%s %s",
        old.appointment_id,
        old.patient_id,
        old.date,
        old.start_time,
        new.date,
        new.start_time,
    )


async def notify_reminder(notification: AppointmentNotification) -> None:
    """Stub: implement SMS/email/push when ready."""
    logger.info(
        "NOTIFY reminder: appointment_id=%s patient_id=%s date=%s %s",
        notification.appointment_id,
        notification.patient_id,
        notification.date,
        notification.start_time,
    )
