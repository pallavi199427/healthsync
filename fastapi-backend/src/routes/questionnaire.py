"""
Questionnaire and Medications API Routes
Endpoints for syncing and retrieving patient questionnaire responses and medications
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends

from ..cognito_auth import Actor
from ..constants import api_path
from ..exceptions import AuthorizationError, ExternalAPIError, HealthSyncError, NotFoundError, ValidationError
from ..external.revival_api import get_revival_client
from ..repositories import QuestionnaireRepository
from ..schemas.questionnaire import (
    SyncResponse, QuestionnaireResponse, MedicationsResponse, SyncHistoryResponse,
    MedicationCreateRequest, MedicationUpdateRequest, MedicationStopRequest,
    MedicationReactivateRequest, MedicationPauseRequest, MedicationResumeRequest,
    MedicationResponse, MedicationHistoryResponse,
    QuestionnaireSessionCreate, QuestionnaireSessionUpdate, QuestionnaireSessionResponse,
    QuestionnaireTemplateResponse
)
from ..repositories import AuditLogRepository
from .deps import get_actor, get_questionnaire_repo, require_staff_actor, get_audit_log_repo


router = APIRouter(prefix=api_path("questionnaire"), tags=["questionnaire"])



@router.post("/{user_id}/sync", response_model=SyncResponse)
async def sync_questionnaire_data(
    user_id: int,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Sync questionnaire data from Revival365 API to local database.

    This endpoint:
    1. Fetches questionnaire responses from Revival365 API
    2. Stores/updates the data in local database
    3. Logs the sync operation

    Args:
        user_id: The patient user ID to sync data for

    Returns:
        SyncResponse with sync details
    """
    sync_started_at = datetime.now(timezone.utc)
    revival_client = get_revival_client()

    try:
        # Fetch questionnaire data from API
        questionnaire_data = await revival_client.get_patient_questionnaire(user_id)

        if not questionnaire_data:
            # No data to sync
            await repo.log_sync(
                user_id=user_id,
                sync_type="questionnaire",
                sync_status="success",
                records_synced=0,
                sync_started_at=sync_started_at
            )
            return SyncResponse(
                success=True,
                user_id=user_id,
                sync_type="questionnaire",
                records_synced=0,
                message="No questionnaire data found for this user",
                synced_at=datetime.now(timezone.utc)
            )

        # Sync to database
        records_synced = await repo.sync_questionnaire_data(user_id, questionnaire_data)

        # Log successful sync
        await repo.log_sync(
            user_id=user_id,
            sync_type="questionnaire",
            sync_status="success",
            records_synced=records_synced,
            sync_started_at=sync_started_at
        )

        return SyncResponse(
            success=True,
            user_id=user_id,
            sync_type="questionnaire",
            records_synced=records_synced,
            message=f"Successfully synced {records_synced} questionnaire responses",
            synced_at=datetime.now(timezone.utc)
        )

    except Exception as e:
        # Log failed sync
        error_message = str(e)
        await repo.log_sync(
            user_id=user_id,
            sync_type="questionnaire",
            sync_status="failed",
            records_synced=0,
            error_message=error_message,
            sync_started_at=sync_started_at
        )
        raise ExternalAPIError(f"Failed to sync questionnaire data: {error_message}")


@router.post("/{user_id}/medications/sync", response_model=SyncResponse)
async def sync_medications_data(
    user_id: int,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Sync medication data from Revival365 API to local database.

    This endpoint:
    1. Fetches medications from Revival365 API
    2. Stores/updates the data in local database
    3. Logs the sync operation

    Args:
        user_id: The patient user ID to sync medications for

    Returns:
        SyncResponse with sync details
    """
    sync_started_at = datetime.now(timezone.utc)
    revival_client = get_revival_client()

    try:
        # Fetch medications from API
        medications = await revival_client.get_patient_medications(user_id)

        if not medications:
            # No medications to sync
            await repo.log_sync(
                user_id=user_id,
                sync_type="medications",
                sync_status="success",
                records_synced=0,
                sync_started_at=sync_started_at
            )
            return SyncResponse(
                success=True,
                user_id=user_id,
                sync_type="medications",
                records_synced=0,
                message="No medications found for this user",
                synced_at=datetime.now(timezone.utc)
            )

        # Sync to database
        records_synced = await repo.sync_medications(user_id, medications)

        # Log successful sync
        await repo.log_sync(
            user_id=user_id,
            sync_type="medications",
            sync_status="success",
            records_synced=records_synced,
            sync_started_at=sync_started_at
        )

        return SyncResponse(
            success=True,
            user_id=user_id,
            sync_type="medications",
            records_synced=records_synced,
            message=f"Successfully synced {records_synced} medications",
            synced_at=datetime.now(timezone.utc)
        )

    except Exception as e:
        # Log failed sync
        error_message = str(e)
        await repo.log_sync(
            user_id=user_id,
            sync_type="medications",
            sync_status="failed",
            records_synced=0,
            error_message=error_message,
            sync_started_at=sync_started_at
        )
        raise ExternalAPIError(f"Failed to sync medications: {error_message}")


@router.post("/{user_id}/sync-all", response_model=SyncResponse)
async def sync_all_data(
    user_id: int,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Sync both questionnaire and medication data from Revival365 API.

    This is a convenience endpoint that syncs both data types in one call.

    Args:
        user_id: The patient user ID to sync all data for

    Returns:
        SyncResponse with combined sync details
    """
    sync_started_at = datetime.now(timezone.utc)
    revival_client = get_revival_client()
    total_records = 0

    try:
        # Fetch and sync questionnaire data
        questionnaire_data = await revival_client.get_patient_questionnaire(user_id)
        if questionnaire_data:
            q_records = await repo.sync_questionnaire_data(user_id, questionnaire_data)
            total_records += q_records

        # Fetch and sync medications
        medications = await revival_client.get_patient_medications(user_id)
        if medications:
            m_records = await repo.sync_medications(user_id, medications)
            total_records += m_records

        # Log successful sync
        await repo.log_sync(
            user_id=user_id,
            sync_type="all",
            sync_status="success",
            records_synced=total_records,
            sync_started_at=sync_started_at
        )

        return SyncResponse(
            success=True,
            user_id=user_id,
            sync_type="all",
            records_synced=total_records,
            message=f"Successfully synced {total_records} total records (questionnaire + medications)",
            synced_at=datetime.now(timezone.utc)
        )

    except Exception as e:
        # Log failed sync
        error_message = str(e)
        await repo.log_sync(
            user_id=user_id,
            sync_type="all",
            sync_status="failed",
            records_synced=total_records,
            error_message=error_message,
            sync_started_at=sync_started_at
        )
        raise ExternalAPIError(f"Failed to sync data: {error_message}")


@router.get("/templates/active", response_model=QuestionnaireTemplateResponse)
async def get_active_questionnaire_template(
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo)
):
    """
    Get the master questionnaire template.
    Returns all topics and questions structured for mobile rendering.
    """
    try:
        rows = await repo.get_questionnaire_template()
        
        # Group flat rows into nested structure
        topics_map = {}
        for row in rows:
            topic_id = row['topic_id']
            if topic_id not in topics_map:
                topics_map[topic_id] = {
                    "topic_id": topic_id,
                    "topic_name": row['topic_name'],
                    "order": row['topic_order'],
                    "questions": []
                }
            if row['question_id']:
                topics_map[topic_id]["questions"].append({
                    "question_id": row['question_id'],
                    "text": row['text'],
                    "optional_type": row['optional_type'],
                    "optionals": row['optionals'],
                    "is_mandatory": row['is_mandatory'],
                    "metadata": row['metadata'],
                    "order": row['question_order']
                })
        
        topics_list = list(topics_map.values())
        total_questions = sum(len(t["questions"]) for t in topics_list)
        
        return QuestionnaireTemplateResponse(
            topics=topics_list,
            total_questions=total_questions
        )
    except Exception as e:
        raise


@router.get("/{user_id}", response_model=QuestionnaireResponse)
async def get_questionnaire_responses(
    user_id: int,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Get questionnaire responses for a user from local database.

    Returns all questionnaire responses with question details organized by topics.

    Args:
        user_id: The patient user ID

    Returns:
        QuestionnaireResponse with all responses
    """
    try:
        responses = await repo.get_questionnaire_responses(user_id)

        return QuestionnaireResponse(
            user_id=user_id,
            responses=responses,
            total_responses=len(responses)
        )

    except Exception as e:
        raise


# ========================================
# Questionnaire Sessions Endpoints (Mobile)
# ========================================

@router.post("/{user_id}/sessions", response_model=QuestionnaireSessionResponse)
async def create_questionnaire_session(
    user_id: int,
    request: QuestionnaireSessionCreate,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: Actor = Depends(get_actor),
):
    """
    Start a new questionnaire session for a user. Mobile/patient-only — no staff
    equivalent exists for sessions today.
    """
    if actor.kind != "patient" or str(user_id) != actor.id:
        raise AuthorizationError("Cannot create a session for another user")
    try:
        session = await repo.create_session(user_id=user_id, status=request.status)
        if not session:
            raise HealthSyncError("Failed to create session")
        # Ensure 'answers' key exists
        session['answers'] = []
        session['session_id'] = str(session['session_id'])
        return QuestionnaireSessionResponse(**session)
    except Exception as e:
        raise


@router.get("/{user_id}/sessions", response_model=List[QuestionnaireSessionResponse])
async def get_user_sessions(
    user_id: int,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: Actor = Depends(get_actor),
):
    """
    Get all questionnaire sessions for a user.
    """
    if actor.kind != "patient" or str(user_id) != actor.id:
        raise AuthorizationError("Cannot access sessions for another user")
    try:
        sessions = await repo.get_user_sessions(user_id=user_id)
        # Ensure answers list exists for parsing
        for s in sessions:
            s['session_id'] = str(s['session_id'])
            if 'answers' not in s:
                s['answers'] = []
        return [QuestionnaireSessionResponse(**s) for s in sessions]
    except Exception as e:
        raise


@router.get("/sessions/{session_id}", response_model=QuestionnaireSessionResponse)
async def get_questionnaire_session(
    session_id: str,
    user_id: int,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: Actor = Depends(get_actor),
):
    """
    Get a specific questionnaire session and its answers.
    """
    if actor.kind != "patient" or str(user_id) != actor.id:
        raise AuthorizationError("Cannot access a session for another user")
    try:
        session = await repo.get_session(session_id=session_id, user_id=user_id)
        if not session:
            raise NotFoundError("Session not found")
        session['session_id'] = str(session['session_id'])
        return QuestionnaireSessionResponse(**session)
    except Exception as e:
        raise


@router.put("/sessions/{session_id}", response_model=QuestionnaireSessionResponse)
async def update_questionnaire_session(
    session_id: str,
    user_id: int,
    request: QuestionnaireSessionUpdate,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: Actor = Depends(get_actor),
):
    """
    Update a session status and/or save partial answers.
    """
    if actor.kind != "patient" or str(user_id) != actor.id:
        raise AuthorizationError("Cannot update a session for another user")
    try:
        # Check if session exists
        existing_session = await repo.get_session(session_id=session_id, user_id=user_id)
        if not existing_session:
            raise NotFoundError("Session not found")
            
        session = await repo.update_session(
            session_id=session_id,
            user_id=user_id,
            status=request.status,
            answers=request.answers
        )
        session['session_id'] = str(session['session_id'])
        return QuestionnaireSessionResponse(**session)
    except Exception as e:
        raise


@router.get("/{user_id}/medications", response_model=MedicationsResponse)
async def get_medications(
    user_id: int,
    active_only: bool = False,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Get medications for a user from local database.

    Args:
        user_id: The patient user ID
        active_only: If True, only return active medications (default: False)

    Returns:
        MedicationsResponse with medications list
    """
    try:
        medications = await repo.get_medications(user_id, active_only=active_only)

        return MedicationsResponse(
            user_id=user_id,
            medications=medications,
            total_medications=len(medications)
        )

    except Exception as e:
        raise


@router.get("/{user_id}/sync-history", response_model=SyncHistoryResponse)
async def get_sync_history(
    user_id: int,
    limit: int = 10,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Get sync history for a user.

    Shows the last N sync operations for this user.

    Args:
        user_id: The patient user ID
        limit: Maximum number of history records to return (default: 10)

    Returns:
        SyncHistoryResponse with sync history
    """
    try:
        history = await repo.get_sync_history(user_id, limit=limit)

        return SyncHistoryResponse(
            user_id=user_id,
            history=history
        )

    except Exception as e:
        raise


# ========================================
# Medication Management Endpoints
# ========================================

@router.post("/{user_id}/medications", response_model=MedicationResponse)
async def create_medication(
    user_id: int,
    request: MedicationCreateRequest,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """
    Create a new user-created medication or supplement.

    Args:
        user_id: The patient user ID
        request: Medication creation data

    Returns:
        MedicationResponse with created medication
    """
    try:
        medication = await repo.create_medication(
            user_id=user_id,
            medication_name=request.medication_name,
            medication_type=request.medication_type,
            dosage=request.dosage,
            frequency=request.frequency,
            start_date=request.start_date,
            end_date=request.end_date,
            note=request.note,
            created_by=actor,
            audit_reason=request.audit_reason,
        )

        if not medication:
            raise HealthSyncError("Failed to create medication")

        await audit_repo.record(
            actor=actor, action="medication.created",
            resource_type="user", resource_id=user_id,
            metadata={"medication_id": medication.get("id"), "medication_name": request.medication_name},
        )

        return MedicationResponse(
            success=True,
            medication=medication,
            message=f"Successfully created {request.medication_type.lower()}: {request.medication_name}"
        )

    except Exception as e:
        raise


@router.put("/{user_id}/medications/{medication_id}", response_model=MedicationResponse)
async def update_medication(
    user_id: int,
    medication_id: int,
    request: MedicationUpdateRequest,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """
    Update an existing medication.

    Args:
        user_id: The patient user ID
        medication_id: The medication record ID
        request: Medication update data

    Returns:
        MedicationResponse with updated medication
    """
    try:
        medication = await repo.update_medication(
            medication_id=medication_id,
            user_id=user_id,
            medication_name=request.medication_name,
            medication_type=request.medication_type,
            dosage=request.dosage,
            frequency=request.frequency,
            start_date=request.start_date,
            end_date=request.end_date,
            note=request.note,
            updated_by=actor,
            audit_reason=request.audit_reason,
        )

        if not medication:
            raise NotFoundError("Medication not found or you don't have permission to update it")

        await audit_repo.record(
            actor=actor, action="medication.updated",
            resource_type="user", resource_id=user_id,
            metadata={"medication_id": medication_id, "audit_reason": request.audit_reason},
        )

        return MedicationResponse(
            success=True,
            medication=medication,
            message="Successfully updated medication"
        )

    except ValueError as e:
        raise ValidationError(str(e))
    except Exception:
        raise


@router.post("/{user_id}/medications/{medication_id}/stop", response_model=MedicationResponse)
async def stop_medication(
    user_id: int,
    medication_id: int,
    request: MedicationStopRequest,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """
    Stop/discontinue a medication.

    Args:
        user_id: The patient user ID
        medication_id: The medication record ID
        request: Stop request data

    Returns:
        MedicationResponse with stopped medication
    """
    try:
        medication = await repo.stop_medication(
            medication_id=medication_id,
            user_id=user_id,
            stopped_by=actor,
            stopped_reason=request.stopped_reason,
            end_date=request.end_date
        )

        if not medication:
            raise NotFoundError("Medication not found or you don't have permission to stop it")

        await audit_repo.record(
            actor=actor, action="medication.stopped",
            resource_type="user", resource_id=user_id,
            metadata={"medication_id": medication_id, "stopped_reason": request.stopped_reason},
        )

        return MedicationResponse(
            success=True,
            medication=medication,
            message=f"Successfully stopped medication: {medication['medication_name']}"
        )

    except Exception:
        raise


@router.post("/{user_id}/medications/{medication_id}/reactivate", response_model=MedicationResponse)
async def reactivate_medication(
    user_id: int,
    medication_id: int,
    request: MedicationReactivateRequest,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Reactivate a stopped medication.

    Args:
        user_id: The patient user ID
        medication_id: The medication record ID
        request: Reactivate request data

    Returns:
        MedicationResponse with reactivated medication
    """
    try:
        medication = await repo.reactivate_medication(
            medication_id=medication_id,
            user_id=user_id,
            reactivated_by=actor,
            audit_reason=request.audit_reason,
        )

        if not medication:
            raise NotFoundError("Medication not found or you don't have permission to reactivate it")

        return MedicationResponse(
            success=True,
            medication=medication,
            message=f"Successfully reactivated medication: {medication['medication_name']}"
        )

    except Exception:
        raise


@router.post("/{user_id}/medications/{medication_id}/pause", response_model=MedicationResponse)
async def pause_medication(
    user_id: int,
    medication_id: int,
    request: MedicationPauseRequest,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Pause a medication temporarily.

    Args:
        user_id: The patient user ID
        medication_id: The medication record ID
        request: Pause request data

    Returns:
        MedicationResponse with paused medication
    """
    try:
        medication = await repo.pause_medication(
            medication_id=medication_id,
            user_id=user_id,
            paused_by=actor,
            paused_reason=request.paused_reason,
            pause_until=request.pause_until
        )

        if not medication:
            raise NotFoundError("Medication not found or cannot be paused (must be active)")

        return MedicationResponse(
            success=True,
            medication=medication,
            message=f"Successfully paused medication: {medication['medication_name']}"
        )

    except Exception:
        raise


@router.post("/{user_id}/medications/{medication_id}/resume", response_model=MedicationResponse)
async def resume_medication(
    user_id: int,
    medication_id: int,
    request: MedicationResumeRequest,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Resume a paused medication.

    Args:
        user_id: The patient user ID
        medication_id: The medication record ID
        request: Resume request data

    Returns:
        MedicationResponse with resumed medication
    """
    try:
        medication = await repo.resume_medication(
            medication_id=medication_id,
            user_id=user_id,
            resumed_by=actor,
            audit_reason=request.audit_reason,
        )

        if not medication:
            raise NotFoundError("Medication not found or is not paused")

        return MedicationResponse(
            success=True,
            medication=medication,
            message=f"Successfully resumed medication: {medication['medication_name']}"
        )

    except Exception:
        raise


@router.delete("/{user_id}/medications/{medication_id}", response_model=MedicationResponse)
async def delete_medication(
    user_id: int,
    medication_id: int,
    audit_reason: Optional[str] = None,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """
    Delete a user-created medication.

    Note: Only user-created medications can be deleted. API-synced medications cannot be deleted.

    Args:
        user_id: The patient user ID
        medication_id: The medication record ID

    Returns:
        MedicationResponse with success status
    """
    try:
        deleted = await repo.delete_medication(
            medication_id=medication_id,
            user_id=user_id,
            deleted_by=actor,
            audit_reason=audit_reason,
        )

        if not deleted:
            raise NotFoundError(
                "Medication not found, you don't have permission, or it's an API-synced medication that cannot be deleted"
            )

        await audit_repo.record(
            actor=actor, action="medication.deleted",
            resource_type="user", resource_id=user_id,
            metadata={"medication_id": medication_id, "audit_reason": audit_reason},
        )

        return MedicationResponse(
            success=True,
            medication=None,
            message="Successfully deleted medication"
        )

    except Exception:
        raise


@router.get("/{user_id}/medications/history", response_model=MedicationHistoryResponse)
async def get_medication_history(
    user_id: int,
    medication_id: Optional[int] = None,
    repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Get medication change history for a user.

    Args:
        user_id: The patient user ID
        medication_id: Optional specific medication record ID to filter by

    Returns:
        MedicationHistoryResponse with history records
    """
    try:
        history = await repo.get_medication_history(user_id=user_id, medication_id=medication_id)

        return MedicationHistoryResponse(
            user_id=user_id,
            medication_id=medication_id,
            history=history,
            total_history=len(history)
        )

    except Exception:
        raise
