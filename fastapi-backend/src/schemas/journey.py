"""
Journey milestone schemas - user progress through onboarding and program stages.
"""
from datetime import datetime
from typing import Optional, Dict, Any, List
from pydantic import BaseModel, Field


class DiagnosticMeta(BaseModel):
    bookingId: Optional[str] = None
    appointmentTs: Optional[int] = None
    labName: Optional[str] = None
    sampleType: Optional[str] = None
    status: Optional[str] = None  # 'scheduled', 'pending_results', 'ready'
    reportUrl: Optional[str] = None


class LogisticsMeta(BaseModel):
    shipmentId: Optional[str] = None
    carrier: Optional[str] = None
    trackingUrl: Optional[str] = None
    status: Optional[str] = None  # 'ordered', 'shipped', 'out_for_delivery', 'delivered'
    etaTs: Optional[int] = None


class AppointmentMeta(BaseModel):
    bookingId: Optional[str] = None
    expertName: Optional[str] = None
    expertTitle: Optional[str] = None
    slotTs: Optional[int] = None
    durationMins: Optional[int] = None
    joinUrl: Optional[str] = None
    status: Optional[str] = None  # 'unscheduled', 'booked', 'joining_soon', 'completed'


class SubscriptionMeta(BaseModel):
    planName: Optional[str] = None
    renewalTs: Optional[int] = None
    includes: Optional[List[str]] = None
    status: Optional[str] = None  # 'active', 'pending', 'expired'


class JourneyMilestoneBase(BaseModel):
    milestone_key: str = Field(..., description="Unique milestone identifier")
    title: str
    description: Optional[str] = None
    kind: str = Field(..., description="subscription, call, diagnostic, logistics, pairing, assessment, consultation, protocol")
    sort_order: int = 0
    phase: str = Field(default="onboarding", description="onboarding, lab, labprep, monitoring")
    status: str = Field(default="LOCKED", description="LOCKED, ACTION_REQUIRED, IN_PROGRESS, COMPLETED")
    meta: Optional[Dict[str, Any]] = None


class JourneyMilestoneCreate(JourneyMilestoneBase):
    user_id: int
    user_plan_id: int


class JourneyMilestoneUpdate(BaseModel):
    status: Optional[str] = None
    meta: Optional[Dict[str, Any]] = None
    audit_reason: Optional[str] = None
    action_taken_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None


class JourneyMilestone(JourneyMilestoneBase):
    id: int
    user_id: int
    user_plan_id: int
    unlocked_at: Optional[datetime] = None
    action_taken_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    updated_by: Optional[str] = None
    audit_reason: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class JourneyPayload(BaseModel):
    """Complete journey response for a user."""
    currentMilestoneId: str = Field(..., description="ID of the current/active milestone")
    milestones: List[JourneyMilestone]
    programName: Optional[str] = "Revival 360 Reversal Program"

    class Config:
        from_attributes = True
