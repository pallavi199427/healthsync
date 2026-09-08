from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel


class SyncResponse(BaseModel):
    """Response model for sync operations"""
    success: bool
    user_id: int
    sync_type: str
    records_synced: int
    message: str
    synced_at: datetime


class QuestionnaireResponse(BaseModel):
    """Response model for questionnaire data"""
    user_id: int
    responses: List[Dict[str, Any]]
    total_responses: int


class QuestionnaireSessionCreate(BaseModel):
    """Request model to create or start a new questionnaire session"""
    status: str = "DRAFT"


class QuestionnaireSessionUpdate(BaseModel):
    """Request model to update an existing questionnaire session"""
    status: Optional[str] = None
    answers: List[Dict[str, Any]] = []


class QuestionnaireSessionResponse(BaseModel):
    """Response model for a session including its state"""
    session_id: str
    user_id: int
    status: str
    started_at: datetime
    completed_at: Optional[datetime] = None
    updated_at: datetime
    answers: Optional[List[Dict[str, Any]]] = None

class MedicationsResponse(BaseModel):
    """Response model for medications data"""
    user_id: int
    medications: List[Dict[str, Any]]
    total_medications: int


class SyncHistoryResponse(BaseModel):
    """Response model for sync history"""
    user_id: int
    history: List[Dict[str, Any]]


class MedicationCreateRequest(BaseModel):
    """Request model for creating a medication"""
    medication_name: str
    medication_type: str
    dosage: str
    frequency: str
    start_date: str
    end_date: Optional[str] = None
    note: Optional[str] = None
    created_by: Optional[str] = None
    audit_reason: Optional[str] = None


class MedicationUpdateRequest(BaseModel):
    """Request model for updating a medication"""
    medication_name: Optional[str] = None
    medication_type: Optional[str] = None
    dosage: Optional[str] = None
    frequency: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    note: Optional[str] = None
    audit_reason: Optional[str] = None


class MedicationStopRequest(BaseModel):
    """Request model for stopping a medication"""
    stopped_by: Optional[str] = None
    stopped_reason: Optional[str] = None
    end_date: Optional[str] = None


class MedicationReactivateRequest(BaseModel):
    """Request model for reactivating a medication"""
    reactivated_by: Optional[str] = None
    audit_reason: Optional[str] = None


class MedicationPauseRequest(BaseModel):
    """Request model for pausing a medication"""
    paused_by: Optional[str] = None
    paused_reason: Optional[str] = None
    pause_until: Optional[str] = None


class MedicationResumeRequest(BaseModel):
    """Request model for resuming a paused medication"""
    resumed_by: Optional[str] = None
    audit_reason: Optional[str] = None


class MedicationResponse(BaseModel):
    """Response model for single medication operation"""
    success: bool
    medication: Optional[Dict[str, Any]] = None
    message: str


class MedicationHistoryResponse(BaseModel):
    """Response model for medication history"""
    user_id: int
    medication_id: Optional[int] = None
    history: List[Dict[str, Any]]
    total_history: int

class QuestionnaireQuestionTemplate(BaseModel):
    """Template model for a single question"""
    question_id: int
    text: str
    optional_type: Optional[str] = None
    optionals: Optional[Any] = None
    is_mandatory: bool = False
    metadata: Optional[Dict[str, Any]] = None
    order: Optional[int] = None

class QuestionnaireTopicTemplate(BaseModel):
    """Template model for a topic containing questions"""
    topic_id: int
    topic_name: str
    order: Optional[int] = None
    questions: List[QuestionnaireQuestionTemplate]

class QuestionnaireTemplateResponse(BaseModel):
    """Response model for the full questionnaire template"""
    topics: List[QuestionnaireTopicTemplate]
    total_questions: int
