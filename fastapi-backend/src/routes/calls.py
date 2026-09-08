"""
Video-call authorization — mints a short-lived signed token that the WebRTC
signalling server (a separate Node service with no DB access) verifies before
accepting a call, instead of trusting a client-supplied doctorId/patientId.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from psycopg import AsyncConnection

from ..auth import create_call_token
from ..cognito_auth import Actor
from ..constants import api_path
from ..db import get_db
from ..exceptions import AuthorizationError, DoctorNotFoundError
from ..appointments.repositories.doctor_repo import get_calendar_id
from ..appointments.services import appointment_service
from .deps import require_patient_access

logger = logging.getLogger(__name__)

router = APIRouter(prefix=api_path("calls"), tags=["calls"])

_STAFF_ROLES_REQUIRING_APPOINTMENT = ("doctor", "dha_admin")
_STAFF_ROLES_WITH_OVERRIDE = ("program_admin", "technical_admin")


@router.post("/authorize")
async def authorize_call(
    user_id: int = Query(..., description="Patient to start/join a video call with"),
    actor: Actor = Depends(require_patient_access),
    conn: AsyncConnection = Depends(get_db),
):
    if actor.kind == "staff" and actor.role in _STAFF_ROLES_REQUIRING_APPOINTMENT:
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        try:
            calendar_id = await get_calendar_id(actor.id, conn)
            appointments, _ = await appointment_service.list_appointments(
                calendar_id=calendar_id,
                doctor_id=actor.id,
                patient_id=str(user_id),
                date_str=today,
                include_past=False,
                conn=conn,
            )
        except DoctorNotFoundError:
            appointments = []
        if not appointments:
            raise AuthorizationError("No appointment scheduled with this patient today")
    elif actor.kind == "staff" and actor.role in _STAFF_ROLES_WITH_OVERRIDE:
        logger.info(
            "Video-call appointment check bypassed by %s override: staff=%s patient=%s",
            actor.role, actor.id, user_id,
        )

    call_token = create_call_token(staff_id=actor.id, patient_id=str(user_id), role=actor.role or actor.kind)
    return {"callToken": call_token, "expiresIn": 120}
