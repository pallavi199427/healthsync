from __future__ import annotations

import logging
import tempfile
import uuid
from datetime import datetime, timezone

from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, File, Form, Path, UploadFile

from ..constants import api_path
from ..exceptions import ExternalAPIError, HealthSyncError, PayloadTooLargeError, UnsupportedMediaTypeError
from ..schemas.patient_support import (
    CreatePlanBody,
    ActivatePlanBody,
    ExpirePlanBody,
    UpdateKitOrderBody,
    CreateKitOrderBody,
    CreateWelcomeCallBody,
    UpdateWelcomeCallBody,
    ScheduleBloodTestBody,
    UpdateBloodTestBody,
    RefundRequestBody,
    RecordManualPaymentBody,
    AssignDoctorBody,
    AssignDhaBody,
)
from ..services.dashboard_service import DashboardService
from ..services.patient_support_service import PatientSupportService
from .deps import get_dashboard_service, get_patient_support_service, require_program_admin

router = APIRouter(prefix=api_path("dashboard/patient"), tags=["patient-support"])
queue_router = APIRouter(prefix=api_path("dashboard"), tags=["patient-support"])
logger = logging.getLogger(__name__)

_ALLOWED_REPORT_CONTENT_TYPES = {"application/pdf", "image/jpeg", "image/jpg", "image/png"}
_MAX_REPORT_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB


@queue_router.get("/support-queue")
async def get_support_queue(
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    """Cross-patient view of pending support items: unpaid plans, stuck kits, overdue labs, failed payments."""
    return await service.get_support_queue()


@router.get("/{user_id}/support-summary")
async def get_support_summary(
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    """Plan, payment, kit delivery, lab test, and device sync status for one patient."""
    return await service.get_support_summary(user_id)


@router.patch("/{user_id}/doctor")
async def assign_patient_doctor(
    body: AssignDoctorBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: DashboardService = Depends(get_dashboard_service),
):
    result = await service.assign_doctor(user_id, body.doctor_id)
    logger.info("Doctor %s assigned to user=%s by staff=%s", body.doctor_id, user_id, token_data.get("sub"))
    return result


@router.patch("/{user_id}/dha")
async def assign_patient_dha(
    body: AssignDhaBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: DashboardService = Depends(get_dashboard_service),
):
    result = await service.assign_dha(user_id, body.dha_id)
    logger.info("DHA %s assigned to user=%s by staff=%s", body.dha_id, user_id, token_data.get("sub"))
    return result


@router.post("/{user_id}/plan")
async def create_patient_plan(
    body: CreatePlanBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    result = await service.create_plan(user_id, body.plan_id, reason=body.reason)
    logger.info(
        "Plan %s created for user=%s by staff=%s reason=%s",
        body.plan_id, user_id, token_data.get("sub"), body.reason,
    )
    return result


@router.post("/{user_id}/plan/activate")
async def activate_patient_plan(
    body: ActivatePlanBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    result = await service.activate_plan(body.user_plan_id, reason=body.reason)
    logger.info(
        "Plan %s activated for user=%s by staff=%s reason=%s",
        body.user_plan_id, user_id, token_data.get("sub"), body.reason,
    )
    return result


@router.post("/{user_id}/plan/expire")
async def expire_patient_plan(
    body: ExpirePlanBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    await service.expire_plan(body.user_plan_id, reason=body.reason)
    logger.info(
        "Plan %s expired for user=%s by staff=%s reason=%s",
        body.user_plan_id, user_id, token_data.get("sub"), body.reason,
    )
    return {"ok": True}


@router.post("/{user_id}/payments")
async def record_patient_manual_payment(
    body: RecordManualPaymentBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    """Record an already-settled offline payment (cash, bank transfer, etc.) against a plan."""
    result = await service.record_manual_payment(
        user_id, body.user_plan_id, body.amount, body.method, body.note,
    )
    logger.info(
        "Manual payment of %s recorded for user=%s by staff=%s",
        body.amount, user_id, token_data.get("sub"),
    )
    return result


@router.post("/{user_id}/kit-orders")
async def create_patient_kit_order(
    body: CreateKitOrderBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    result = await service.create_kit_order(
        user_id, body.user_plan_id, is_replacement=body.is_replacement, address_snapshot=body.address_snapshot,
    )
    logger.info(
        "Kit order created for user=%s (replacement=%s) by staff=%s",
        user_id, body.is_replacement, token_data.get("sub"),
    )
    return result


@router.patch("/{user_id}/kit-orders/{kit_order_id}")
async def update_patient_kit_order(
    body: UpdateKitOrderBody,
    user_id: int = Path(...),
    kit_order_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    result = await service.update_kit_order(
        user_id, kit_order_id, body.status,
        courier_name=body.courier_name, tracking_number=body.tracking_number, tracking_url=body.tracking_url,
    )
    logger.info("Kit order %s updated to %s for user=%s by staff=%s", kit_order_id, body.status, user_id, token_data.get("sub"))
    return result


@router.post("/{user_id}/welcome-call")
async def create_patient_welcome_call(
    body: CreateWelcomeCallBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    result = await service.create_welcome_call(
        user_id, body.user_plan_id, scheduled_at=body.scheduled_at, created_by=token_data.get("sub"),
    )
    logger.info("Welcome call created for user=%s by staff=%s", user_id, token_data.get("sub"))
    return result


@router.patch("/{user_id}/welcome-call/{call_id}")
async def update_patient_welcome_call(
    body: UpdateWelcomeCallBody,
    user_id: int = Path(...),
    call_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    result = await service.update_welcome_call(
        user_id, call_id, body.status,
        outcome=body.outcome, notes=body.notes, duration_minutes=body.duration_minutes,
        caller_name=body.caller_name, reason=body.reason,
    )
    logger.info("Welcome call %s updated to %s for user=%s by staff=%s", call_id, body.status, user_id, token_data.get("sub"))
    return result


@router.post("/{user_id}/blood-tests")
async def schedule_patient_blood_test(
    body: ScheduleBloodTestBody,
    user_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    test_label = body.test_type_other if body.test_type == "other" and body.test_type_other else body.test_type
    result = await service.schedule_blood_test(
        user_id=user_id, user_plan_id=body.user_plan_id, vendor_name=body.vendor_name,
        test_panel=[test_label], scheduled_at=body.scheduled_at, collection_address=body.collection_address,
    )
    logger.info("Blood test (%s) scheduled for user=%s by staff=%s", test_label, user_id, token_data.get("sub"))
    return result


@router.patch("/{user_id}/blood-tests/{blood_test_id}")
async def update_patient_blood_test(
    body: UpdateBloodTestBody,
    user_id: int = Path(...),
    blood_test_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    result = await service.update_blood_test(
        user_id, blood_test_id, body.status,
        scheduled_at=body.scheduled_at, collected_at=body.collected_at, notes=body.notes,
    )
    logger.info("Blood test %s updated to %s for user=%s by staff=%s", blood_test_id, body.status, user_id, token_data.get("sub"))
    return result


@router.post("/{user_id}/blood-tests/{blood_test_id}/report")
async def upload_patient_lab_report(
    user_id: int = Path(...),
    blood_test_id: int = Path(...),
    file: UploadFile = File(...),
    hba1c: float | None = Form(None),
    fasting_glucose: float | None = Form(None),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    """
    Attach a lab report file (PDF or image) plus manually-entered key values.
    No OCR — hba1c/fasting_glucose are typed in by the admin from the report.
    """
    if file.content_type not in _ALLOWED_REPORT_CONTENT_TYPES:
        raise UnsupportedMediaTypeError(
            f"Invalid file type. Allowed types: {', '.join(sorted(_ALLOWED_REPORT_CONTENT_TYPES))}"
        )

    size = 0
    tmp = tempfile.SpooledTemporaryFile(max_size=_MAX_REPORT_SIZE_BYTES, mode="w+b")
    try:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > _MAX_REPORT_SIZE_BYTES:
                raise PayloadTooLargeError(f"File too large. Maximum size: {_MAX_REPORT_SIZE_BYTES // (1024 * 1024)}MB")
            tmp.write(chunk)
        tmp.seek(0)

        timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        file_uuid = str(uuid.uuid4())[:8]
        ext = ("." + file.filename.rsplit(".", 1)[-1].lower()) if file.filename and "." in file.filename else ".pdf"
        s3_key = f"lab_reports/{user_id}/{blood_test_id}_{timestamp}_{file_uuid}{ext}"

        result = await service.attach_lab_report(
            user_id=user_id, blood_test_id=blood_test_id,
            file_obj=tmp, s3_key=s3_key, content_type=file.content_type,
            hba1c=hba1c, fasting_glucose=fasting_glucose,
        )
    except HealthSyncError:
        raise
    except ClientError as e:
        logger.exception("Lab report S3 upload failed")
        raise ExternalAPIError(f"Lab report upload failed: {e}") from e
    finally:
        tmp.close()

    logger.info("Lab report attached for blood_test=%s user=%s by staff=%s", blood_test_id, user_id, token_data.get("sub"))
    return result


@router.post("/{user_id}/payments/{payment_id}/refund")
async def refund_patient_payment(
    body: RefundRequestBody,
    user_id: int = Path(...),
    payment_id: int = Path(...),
    token_data: dict = Depends(require_program_admin),
    service: PatientSupportService = Depends(get_patient_support_service),
):
    """
    Refund contract endpoint. Validates the payment and logs the request, then raises
    RefundNotAvailableError — no payment gateway refund integration exists yet.
    """
    await service.request_refund(user_id, payment_id, body.amount, body.reason)
