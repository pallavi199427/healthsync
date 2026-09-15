from __future__ import annotations

import hashlib
import hmac
import json
import logging

from fastapi import APIRouter, Depends, Request

from ..cognito_auth import Actor
from ..constants import api_path
from ..exceptions import ValidationError, InternalServerError, NotFoundError, AuthorizationError
from ..settings import settings
from ..repositories import PaymentRepository, UserRepository
from ..schemas.payments import (
    CreateUserPlanBody,
    CreateRazorpayOrderBody,
    PlaceBloodTestOrderBody,
    UpdateKitStatusBody,
    UpdateBloodTestBody,
    AttachLabReportBody,
)
from .deps import get_actor, get_payment_repo, get_user_repo


def _require_patient(actor: Actor) -> str:
    """
    These /commercial/... routes are the patient's own self-service endpoints
    (staff have separate, admin-gated equivalents under /dashboard/patient/...
    in patient_support.py) — so unlike bootstrap/data-export, staff are not
    allowed to act on behalf of a patient here at all.
    """
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    return actor.id

router = APIRouter(prefix=api_path("commercial"))
logger = logging.getLogger(__name__)


# =============================================================================
# Plans
# =============================================================================

@router.get("/plans")
async def list_plans(repo: PaymentRepository = Depends(get_payment_repo)):
    try:
        return await repo.list_plans()
    except Exception as e:
        logger.exception("Failed to list plans")
        raise InternalServerError("Failed to fetch plans") from e


@router.post("/user-plans")
async def create_user_plan(
    body: CreateUserPlanBody,
    actor: Actor = Depends(get_actor),
    repo: PaymentRepository = Depends(get_payment_repo),
):
    user_id = _require_patient(actor)
    try:
        return await repo.create_user_plan(int(user_id), body.plan_id)
    except Exception as e:
        logger.exception("Failed to create user plan user=%s plan=%s", user_id, body.plan_id)
        raise InternalServerError("Failed to create user plan") from e


# =============================================================================
# Payments
# =============================================================================

@router.post("/payments/initiate")
async def initiate_payment(
    body: CreateRazorpayOrderBody,
    actor: Actor = Depends(get_actor),
    repo: PaymentRepository = Depends(get_payment_repo),
):
    user_id = _require_patient(actor)
    razorpay_order_id = f"order_placeholder_{body.user_plan_id}"
    return await repo.record_payment(
        user_id=int(user_id),
        user_plan_id=body.user_plan_id,
        amount_inr=body.amount_inr,
        razorpay_order_id=razorpay_order_id,
    )


@router.post("/payments/webhook")
async def razorpay_webhook(
    request: Request,
    repo: PaymentRepository = Depends(get_payment_repo),
    user_repo: UserRepository = Depends(get_user_repo),
):
    webhook_secret = settings.RAZORPAY_WEBHOOK_SECRET
    body_bytes = await request.body()

    if not webhook_secret:
        logger.error("Razorpay webhook rejected: RAZORPAY_WEBHOOK_SECRET is not configured")
        raise InternalServerError("Webhook is not configured")

    received_sig = request.headers.get("x-razorpay-signature", "")
    expected_sig = hmac.new(
        webhook_secret.encode(), body_bytes, hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(received_sig, expected_sig):
        raise ValidationError("invalid_signature")

    try:
        payload = json.loads(body_bytes)
    except json.JSONDecodeError as e:
        raise ValidationError("invalid_webhook_payload") from e

    event = payload.get("event", "")

    try:
        if event == "payment.captured":
            payment_entity = payload["payload"]["payment"]["entity"]
            razorpay_order_id = payment_entity.get("order_id")
            razorpay_payment_id = payment_entity.get("id")
            razorpay_signature = request.headers.get("x-razorpay-signature")
            payment_method = payment_entity.get("method")

            payment = await repo.update_payment(
                razorpay_order_id=razorpay_order_id, status="captured",
                razorpay_payment_id=razorpay_payment_id,
                razorpay_signature=razorpay_signature,
                payment_method=payment_method, raw_webhook=payload,
            )
            if not payment:
                logger.warning("Webhook: payment row not found for order %s", razorpay_order_id)
                return {"ok": True}

            user_id = payment["user_id"]
            user_plan_id = payment["user_plan_id"]

            await repo.activate_user_plan(user_plan_id)

            profile = await user_repo.get_user_profile(user_id)
            address = None
            if profile:
                address = {
                    "address": profile.get("address"), "city": profile.get("city"),
                    "state": profile.get("state"), "zipcode": profile.get("zipcode"),
                }
            await repo.create_kit_order(user_id, user_plan_id, address_snapshot=address)
            await repo.place_blood_test_order(
                user_id=user_id, user_plan_id=user_plan_id,
                vendor_name=settings.DEFAULT_BLOOD_TEST_VENDOR,
                test_sequence=settings.DEFAULT_BLOOD_TEST_SEQUENCE,
            )
            logger.info("Payment captured: user=%s plan=%s", user_id, user_plan_id)

        elif event == "payment.failed":
            payment_entity = payload["payload"]["payment"]["entity"]
            razorpay_order_id = payment_entity.get("order_id")
            await repo.update_payment(
                razorpay_order_id=razorpay_order_id, status="failed", raw_webhook=payload,
            )

    except (KeyError, TypeError) as e:
        logger.exception("Webhook payload missing expected field: %s", e)
        raise ValidationError("malformed_webhook_payload") from e
    except Exception as e:
        logger.exception("Webhook processing failed for event=%s", event)
        raise InternalServerError("Webhook processing failed") from e

    return {"ok": True}


# =============================================================================
# Kit Orders
# =============================================================================

@router.patch("/kit-orders/{kit_order_id}")
async def update_kit_order(
    kit_order_id: int,
    body: UpdateKitStatusBody,
    actor: Actor = Depends(get_actor),
    repo: PaymentRepository = Depends(get_payment_repo),
):
    user_id = _require_patient(actor)
    try:
        existing = await repo.get_kit_order_by_id(kit_order_id)
        if not existing or existing["user_id"] != int(user_id):
            raise NotFoundError("kit_order_not_found")
        result = await repo.update_kit_order(
            kit_order_id=kit_order_id, status=body.status,
            courier_name=body.courier_name, tracking_number=body.tracking_number,
            tracking_url=body.tracking_url,
        )
        if result is None:
            raise NotFoundError("kit_order_not_found")
        return result
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to update kit order kit_order_id=%s", kit_order_id)
        raise InternalServerError("Failed to update kit order") from e


# =============================================================================
# Blood Tests
# =============================================================================

@router.post("/blood-tests")
async def place_blood_test(
    body: PlaceBloodTestOrderBody,
    actor: Actor = Depends(get_actor),
    repo: PaymentRepository = Depends(get_payment_repo),
):
    user_id = _require_patient(actor)
    try:
        return await repo.place_blood_test_order(
            user_id=int(user_id), user_plan_id=body.user_plan_id,
            vendor_name=body.vendor_name, vendor_order_id=body.vendor_order_id,
            vendor_user_id=body.vendor_user_id, plan_name=body.plan_name,
            test_panel=body.test_panel, test_sequence=body.test_sequence,
            scheduled_at=body.scheduled_at, collection_address=body.collection_address,
        )
    except Exception as e:
        logger.exception("Failed to place blood test user=%s", user_id)
        raise InternalServerError("Failed to place blood test order") from e


@router.patch("/blood-tests/{blood_test_id}")
async def update_blood_test(
    blood_test_id: int,
    body: UpdateBloodTestBody,
    actor: Actor = Depends(get_actor),
    repo: PaymentRepository = Depends(get_payment_repo),
):
    user_id = _require_patient(actor)
    try:
        existing = await repo.get_blood_test_by_id(blood_test_id)
        if not existing or existing["user_id"] != int(user_id):
            raise NotFoundError("blood_test_not_found")
        result = await repo.update_blood_test(
            blood_test_id=blood_test_id, status=body.status,
            scheduled_at=body.scheduled_at, collected_at=body.collected_at,
            vendor_order_id=body.vendor_order_id, notes=body.notes,
        )
        if result is None:
            raise NotFoundError("blood_test_not_found")
        return result
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to update blood test blood_test_id=%s", blood_test_id)
        raise InternalServerError("Failed to update blood test") from e


# =============================================================================
# Lab Reports
# =============================================================================

@router.post("/lab-reports")
async def attach_lab_report(
    body: AttachLabReportBody,
    actor: Actor = Depends(get_actor),
    repo: PaymentRepository = Depends(get_payment_repo),
):
    user_id = _require_patient(actor)
    try:
        existing = await repo.get_blood_test_by_id(body.blood_test_id)
        if not existing or existing["user_id"] != int(user_id):
            raise NotFoundError("blood_test_not_found")
        return await repo.attach_lab_report(
            user_id=int(user_id), blood_test_id=body.blood_test_id,
            report_type=body.report_type, report_url=body.report_url,
            raw_results=body.raw_results, hba1c=body.hba1c,
            fasting_glucose=body.fasting_glucose,
        )
    except NotFoundError:
        raise
    except Exception as e:
        logger.exception("Failed to attach lab report user=%s blood_test_id=%s", user_id, body.blood_test_id)
        raise InternalServerError("Failed to attach lab report") from e
