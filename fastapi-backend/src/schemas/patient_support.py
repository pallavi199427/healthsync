from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel


class CreatePlanBody(BaseModel):
    plan_id: int
    reason: Optional[str] = None


class ActivatePlanBody(BaseModel):
    user_plan_id: int
    reason: Optional[str] = None


class ExpirePlanBody(BaseModel):
    user_plan_id: int
    reason: Optional[str] = None


class UpdateKitOrderBody(BaseModel):
    status: str
    courier_name: Optional[str] = None
    tracking_number: Optional[str] = None
    tracking_url: Optional[str] = None


class CreateKitOrderBody(BaseModel):
    user_plan_id: int
    is_replacement: bool = False
    address_snapshot: Optional[dict] = None


class ScheduleBloodTestBody(BaseModel):
    user_plan_id: int
    vendor_name: str
    test_type: str
    test_type_other: Optional[str] = None
    scheduled_at: Optional[datetime] = None
    collection_address: Optional[dict] = None


class UpdateBloodTestBody(BaseModel):
    status: str
    scheduled_at: Optional[datetime] = None
    collected_at: Optional[datetime] = None
    notes: Optional[str] = None


class RefundRequestBody(BaseModel):
    amount: float
    reason: str


class RecordManualPaymentBody(BaseModel):
    user_plan_id: int
    amount: float
    method: str
    note: Optional[str] = None


class AssignDoctorBody(BaseModel):
    doctor_id: Optional[int] = None


class AssignDhaBody(BaseModel):
    dha_id: Optional[int] = None
