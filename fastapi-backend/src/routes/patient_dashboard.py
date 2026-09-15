# routes/patient_dashboard.py
# Consolidated from the Express Patient API (patient-api service)
# Provides: patients list, patient info, reports, protocols, notes, daily checks, weekly targets

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query

from ..cognito_auth import Actor, format_actor
from ..constants import api_path
from ..repositories import AuditLogRepository
from ..schemas.dashboard import NoteCreate, NoteDelete, NoteUpdate, ProtocolSave, WeeklyTargetsSave
from ..services.dashboard_service import DashboardService
from .deps import get_actor, get_dashboard_repo, get_dashboard_service, require_staff_actor, require_patient_access, get_audit_log_repo

router = APIRouter(prefix=api_path("dashboard"), tags=["patient-dashboard"])


@router.get("/patients")
async def list_patients(
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(get_actor),
):
    """Fetch all patients with basic info, sorted by plan expiry. Doctors and DHAs
    only see patients assigned to them; program_admin/technical_admin see everyone."""
    assigned_to = None
    if actor.role == "doctor":
        assigned_to = ("assigned_doctor_id", actor.id)
    elif actor.role == "dha_admin":
        assigned_to = ("assigned_dha_id", actor.id)
    return await service.list_patients(assigned_to)


@router.get("/patient-info/{user_id}")
async def get_patient_info(
    user_id: int,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Fetch detailed patient information including profile data and journey milestones."""
    return await service.get_patient_info(user_id)


@router.get("/reports/{user_id}")
async def get_report_list(
    user_id: int,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Fetch list of all reports for a patient (id, report_date, generated_at)."""
    return await service.get_report_list(user_id)


@router.get("/report/{user_id}")
async def get_report(
    user_id: int,
    report_id: Optional[int] = Query(None),
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Fetch patient health report JSON. Pass ?report_id=<int> to fetch a specific report."""
    return await service.get_report(user_id, report_id=report_id)


@router.get("/report/comparison/{user_id}")
async def get_report_comparison(
    user_id: int,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Fetch report comparison data."""
    return await service.get_report_comparison(user_id)


@router.get("/protocol/{user_id}")
async def get_protocol(
    user_id: int,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Fetch the latest protocol for a patient."""
    return await service.get_protocol(user_id)


@router.post("/protocol/{user_id}")
async def save_protocol(
    user_id: int,
    body: ProtocolSave,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """Create or update a protocol for a patient."""
    result = await service.save_protocol(user_id, body, format_actor(actor))
    await audit_repo.record(
        actor=format_actor(actor), action="protocol.saved", resource_type="user", resource_id=user_id,
    )
    return result


@router.post("/patient/{user_id}/protocol")
async def save_protocol_alias(
    user_id: int,
    body: ProtocolSave,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Alias endpoint for protocol server compatibility."""
    return await service.save_protocol(user_id, body, format_actor(actor))


@router.post("/patient/{user_id}/weekly-targets")
async def save_weekly_targets(
    user_id: int,
    body: WeeklyTargetsSave,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Save weekly targets for a patient."""
    return await service.save_weekly_targets(user_id, body, format_actor(actor))


@router.get("/notes/{user_id}")
async def get_notes(
    user_id: int,
    includeDeleted: bool = Query(False),
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Fetch all notes for a patient."""
    return await service.get_notes(user_id, include_deleted=includeDeleted)


@router.post("/notes")
async def create_note(
    body: NoteCreate,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(get_actor),
    dashboard_repo=Depends(get_dashboard_repo),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """Create a new patient note."""
    await require_patient_access(body.user_id, actor, dashboard_repo)
    result = await service.create_note(body, format_actor(actor))
    await audit_repo.record(
        actor=format_actor(actor), action="note.created", resource_type="user", resource_id=body.user_id,
        metadata={"note_id": result.get("note", {}).get("id")},
    )
    return result


@router.put("/notes/{note_id}")
async def update_note(
    note_id: int,
    body: NoteUpdate,
    service: DashboardService = Depends(get_dashboard_service),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """Update an existing note."""
    result = await service.update_note(note_id, body, actor)
    await audit_repo.record(
        actor=actor, action="note.updated", resource_type="note", resource_id=note_id,
    )
    return result


@router.delete("/notes/{note_id}")
async def delete_note(
    note_id: int,
    body: NoteDelete,
    service: DashboardService = Depends(get_dashboard_service),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """Soft delete a note."""
    result = await service.delete_note(note_id, body, actor)
    await audit_repo.record(
        actor=actor, action="note.deleted", resource_type="note", resource_id=note_id,
    )
    return result


@router.get("/notes/{user_id}/stats")
async def get_note_stats(
    user_id: int,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Get statistics for patient notes."""
    return await service.get_note_stats(user_id)


@router.get("/check/{user_id}")
async def get_daily_check(
    user_id: int,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Check if patient completed check-in today."""
    return await service.get_daily_check(user_id)


@router.post("/check/{user_id}")
async def mark_daily_check(
    user_id: int,
    service: DashboardService = Depends(get_dashboard_service),
    actor: Actor = Depends(require_patient_access),
):
    """Mark patient as checked for today."""
    return await service.mark_daily_check(user_id)
