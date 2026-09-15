from __future__ import annotations

from datetime import datetime
from typing import Optional, Literal

from pydantic import BaseModel, ConfigDict, Field


# --- Plans ---

class PlanOut(BaseModel):
    id: int
    name: str
    duration_days: int
    price_inr: float
    features: Optional[list] = None
    is_active: bool


class CreateUserPlanBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan_id: int


class UserPlanOut(BaseModel):
    id: int
    user_id: int
    plan_id: int
    status: str
    started_at: Optional[datetime] = None
    expires_at: Optional[datetime] = None
    created_at: datetime


# --- Payments ---

class CreateRazorpayOrderBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_plan_id: int
    amount_inr: float


class RazorpayWebhookBody(BaseModel):
    """Raw Razorpay webhook payload — validated by signature, not schema."""
    model_config = ConfigDict(extra="allow")
    event: str
    payload: dict


class PaymentOut(BaseModel):
    id: int
    user_id: int
    user_plan_id: int
    razorpay_order_id: Optional[str] = None
    razorpay_payment_id: Optional[str] = None
    amount_inr: float
    currency: str
    status: str
    payment_method: Optional[str] = None
    paid_at: Optional[datetime] = None
    created_at: datetime


# --- Kit Orders ---

class UpdateKitStatusBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal[
        "pending", "dispatched", "in_transit",
        "out_for_delivery", "delivered", "failed", "returned"
    ]
    courier_name: Optional[str] = None
    tracking_number: Optional[str] = None
    tracking_url: Optional[str] = None


class KitOrderOut(BaseModel):
    id: int
    user_id: int
    user_plan_id: int
    is_replacement: bool
    status: str
    courier_name: Optional[str] = None
    tracking_number: Optional[str] = None
    tracking_url: Optional[str] = None
    address_snapshot: Optional[dict] = None
    dispatched_at: Optional[datetime] = None
    delivered_at: Optional[datetime] = None
    created_at: datetime


# --- Blood Tests ---

class PlaceBloodTestOrderBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_plan_id: int
    vendor_name: str
    vendor_order_id: Optional[str] = None
    vendor_user_id: Optional[str] = None
    plan_name: Optional[str] = None
    test_panel: Optional[list] = None
    test_sequence: int = 1
    scheduled_at: Optional[datetime] = None
    collection_address: Optional[dict] = None


class UpdateBloodTestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal[
        "order_placed", "scheduled", "sample_collected",
        "processing", "completed", "cancelled", "failed"
    ]
    scheduled_at: Optional[datetime] = None
    collected_at: Optional[datetime] = None
    vendor_order_id: Optional[str] = None
    notes: Optional[str] = None


class BloodTestOut(BaseModel):
    id: int
    user_id: int
    user_plan_id: int
    test_sequence: int
    vendor_name: str
    vendor_order_id: Optional[str] = None
    vendor_user_id: Optional[str] = None
    plan_name: Optional[str] = None
    test_panel: Optional[list] = None
    scheduled_at: Optional[datetime] = None
    collection_address: Optional[dict] = None
    collected_at: Optional[datetime] = None
    status: str
    notes: Optional[str] = None
    created_at: datetime


# --- Lab Reports ---

class AttachLabReportBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    blood_test_id: int
    report_type: Literal["full", "partial", "amended"] = "full"
    report_url: Optional[str] = None
    raw_results: Optional[dict] = None
    hba1c: Optional[float] = None
    fasting_glucose: Optional[float] = None


class LabReportOut(BaseModel):
    id: int
    user_id: int
    blood_test_id: int
    report_type: str
    report_url: Optional[str] = None
    raw_results: Optional[dict] = None
    hba1c: Optional[float] = None
    fasting_glucose: Optional[float] = None
    uploaded_at: Optional[datetime] = None
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    created_at: datetime


# --- User Lifecycle ---

class UserLifecycleOut(BaseModel):
    user_id: int
    stage: str
    current_plan_id: Optional[int] = None
    current_kit_id: Optional[int] = None
    current_test_id: Optional[int] = None
    current_report_id: Optional[int] = None
    data_flowing: bool
    protocol_ready: bool
    total_plans: int
    total_blood_tests: int
    updated_at: datetime
    created_at: datetime


# --- Payment Orders (Razorpay checkout flow) ---

class CreateOrderRequest(BaseModel):
    user_id: str
    plan_id: str
    amount: int = Field(..., gt=0)
    currency: str = Field(default="INR", pattern="^INR$")
    type: str = "subscription"
    notes: dict | None = None


class CreateOrderResponse(BaseModel):
    success: bool
    order_id: str
    amount: int
    currency: str
    receipt: str
    planDetails: dict


class VerifyPaymentRequest(BaseModel):
    order_id: str
    payment_id: str
    signature: str
    user_id: str


class VerifyPaymentResponse(BaseModel):
    success: bool
    verified: bool
    message: str
    transaction_id: str | None = None
    orderDetails: dict | None = None
