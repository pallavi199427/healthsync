from __future__ import annotations

import logging
import uuid
from typing import Any

from psycopg import AsyncConnection
from starlette.concurrency import run_in_threadpool

from ..core.s3 import upload_fileobj
from ..exceptions import NotFoundError, RefundNotAvailableError
from ..repositories import PaymentRepository, DeviceRepository

logger = logging.getLogger(__name__)


class PatientSupportService:
    """
    Program-admin support tooling for one patient's account status:
    plan/payment state, kit delivery tracking, lab test scheduling, device sync.
    """

    def __init__(self, payment_repo: PaymentRepository, device_repo: DeviceRepository, conn: AsyncConnection):
        self.payment_repo = payment_repo
        self.device_repo = device_repo
        self.conn = conn

    async def get_support_queue(self) -> dict[str, Any]:
        """
        Cross-patient view of pending support items for program_admin triage:
        counts for the Home tiles, plus a flat sorted-by-oldest-first list to drill into.
        """
        counts = {
            "unpaid_plans": await self.payment_repo.count_unpaid_plans(),
            "kits_pending": await self.payment_repo.count_pending_kit_orders(),
            "labs_pending": await self.payment_repo.count_pending_blood_tests(),
            "failed_payments": await self.payment_repo.count_failed_payments(),
        }

        items: list[dict[str, Any]] = []
        for row in await self.payment_repo.list_unpaid_plan_items():
            items.append({
                "user_id": row["user_id"],
                "patient_name": row.get("display_name") or f"Patient {row['user_id']}",
                "category": "unpaid_plan",
                "reason": "Plan created but payment never completed",
                "pending_since": row["pending_since"],
            })
        for row in await self.payment_repo.list_pending_kit_order_items():
            items.append({
                "user_id": row["user_id"],
                "patient_name": row.get("display_name") or f"Patient {row['user_id']}",
                "category": "kit_pending",
                "reason": f"Kit order {row['status']}",
                "pending_since": row["pending_since"],
            })
        for row in await self.payment_repo.list_pending_blood_test_items():
            items.append({
                "user_id": row["user_id"],
                "patient_name": row.get("display_name") or f"Patient {row['user_id']}",
                "category": "lab_pending",
                "reason": f"Lab test {row['status']}",
                "pending_since": row["pending_since"],
            })
        for row in await self.payment_repo.list_failed_payment_items():
            items.append({
                "user_id": row["user_id"],
                "patient_name": row.get("display_name") or f"Patient {row['user_id']}",
                "category": "payment_failed",
                "reason": f"Payment of ₹{row['amount_inr']} failed",
                "pending_since": row["pending_since"],
            })

        items.sort(key=lambda i: i["pending_since"] or "")
        return {"counts": counts, "items": items}

    async def get_support_summary(self, user_id: int) -> dict[str, Any]:
        plan = await self.payment_repo.get_active_plan_for_user(user_id)
        payments = await self.payment_repo.list_payments_for_user(user_id)
        kit_orders = await self.payment_repo.list_kit_orders_for_user(user_id)
        blood_tests = await self.payment_repo.list_blood_tests_for_user(user_id)
        calls = await self.payment_repo.list_calls_for_user(user_id)
        devices = await self.device_repo.get_devices_history(str(user_id))
        return {
            "plan": plan,
            "payments": payments,
            "kit_orders": kit_orders,
            "blood_tests": blood_tests,
            "calls": calls,
            "devices": devices,
        }

    async def create_plan(self, user_id: int, plan_id: int, reason: str | None = None) -> dict[str, Any]:
        return await self.payment_repo.create_user_plan(user_id, plan_id, reason=reason)

    async def activate_plan(self, user_plan_id: int, reason: str | None = None) -> dict[str, Any]:
        return await self.payment_repo.activate_user_plan(user_plan_id, reason=reason)

    async def expire_plan(self, user_plan_id: int, reason: str | None = None) -> None:
        await self.payment_repo.expire_user_plan(user_plan_id, reason=reason)

    async def record_manual_payment(
        self, user_id: int, user_plan_id: int, amount: float, method: str, note: str | None,
    ) -> dict[str, Any]:
        synthetic_order_id = f"manual-{uuid.uuid4().hex[:12]}"
        return await self.payment_repo.record_manual_payment(
            user_id=user_id, user_plan_id=user_plan_id, amount_inr=amount,
            payment_method=method, note=note, razorpay_order_id=synthetic_order_id,
        )

    async def create_kit_order(
        self, user_id: int, user_plan_id: int, is_replacement: bool = False, address_snapshot: dict | None = None,
    ) -> dict[str, Any]:
        return await self.payment_repo.create_kit_order(
            user_id, user_plan_id, address_snapshot=address_snapshot, is_replacement=is_replacement,
        )

    async def update_kit_order(
        self,
        user_id: int,
        kit_order_id: int,
        status: str,
        courier_name: str | None = None,
        tracking_number: str | None = None,
        tracking_url: str | None = None,
    ) -> dict[str, Any]:
        existing = await self.payment_repo.get_kit_order_by_id(kit_order_id)
        if not existing or existing["user_id"] != user_id:
            raise NotFoundError(f"Kit order '{kit_order_id}' not found for user '{user_id}'")
        result = await self.payment_repo.update_kit_order(
            kit_order_id, status,
            courier_name=courier_name, tracking_number=tracking_number, tracking_url=tracking_url,
        )
        if not result:
            raise NotFoundError(f"Kit order '{kit_order_id}' not found")
        return result

    async def create_welcome_call(
        self, user_id: int, user_plan_id: int, scheduled_at=None, created_by: str | None = None,
    ) -> dict[str, Any]:
        return await self.payment_repo.create_call(
            user_id, user_plan_id, call_type="welcome_call", scheduled_at=scheduled_at, created_by=created_by,
        )

    async def update_welcome_call(
        self,
        user_id: int,
        call_id: int,
        status: str,
        outcome: str | None = None,
        notes: str | None = None,
        duration_minutes: int | None = None,
        caller_name: str | None = None,
        reason: str | None = None,
    ) -> dict[str, Any]:
        existing = await self.payment_repo.get_call_by_id(call_id)
        if not existing or existing["user_id"] != user_id:
            raise NotFoundError(f"Call '{call_id}' not found for user '{user_id}'")
        if status == "completed":
            result = await self.payment_repo.mark_call_done(
                call_id, outcome=outcome, notes=notes, duration_minutes=duration_minutes, caller_name=caller_name,
            )
        else:
            result = await self.payment_repo.mark_call_not_done(call_id, reason=reason)
        if not result:
            raise NotFoundError(f"Call '{call_id}' not found")
        return result

    async def schedule_blood_test(
        self,
        user_id: int,
        user_plan_id: int,
        vendor_name: str,
        test_panel: list | None = None,
        scheduled_at=None,
        collection_address: dict | None = None,
    ) -> dict[str, Any]:
        return await self.payment_repo.place_blood_test_order(
            user_id=user_id, user_plan_id=user_plan_id, vendor_name=vendor_name,
            test_panel=test_panel, scheduled_at=scheduled_at, collection_address=collection_address,
        )

    async def update_blood_test(
        self,
        user_id: int,
        blood_test_id: int,
        status: str,
        scheduled_at=None,
        collected_at=None,
        notes: str | None = None,
    ) -> dict[str, Any]:
        existing = await self.payment_repo.get_blood_test_by_id(blood_test_id)
        if not existing or existing["user_id"] != user_id:
            raise NotFoundError(f"Blood test '{blood_test_id}' not found for user '{user_id}'")
        result = await self.payment_repo.update_blood_test(
            blood_test_id, status, scheduled_at=scheduled_at, collected_at=collected_at, notes=notes,
        )
        if not result:
            raise NotFoundError(f"Blood test '{blood_test_id}' not found")
        return result

    async def attach_lab_report(
        self,
        user_id: int,
        blood_test_id: int,
        file_obj,
        s3_key: str,
        content_type: str,
        hba1c: float | None = None,
        fasting_glucose: float | None = None,
    ) -> dict[str, Any]:
        existing = await self.payment_repo.get_blood_test_by_id(blood_test_id)
        if not existing or existing["user_id"] != user_id:
            raise NotFoundError(f"Blood test '{blood_test_id}' not found for user '{user_id}'")
        report_url = await run_in_threadpool(upload_fileobj, file_obj, s3_key, content_type or "application/pdf")
        return await self.payment_repo.attach_lab_report(
            user_id=user_id, blood_test_id=blood_test_id, report_url=report_url,
            hba1c=hba1c, fasting_glucose=fasting_glucose,
        )

    async def request_refund(self, user_id: int, payment_id: int, amount: float, reason: str) -> None:
        payment = await self.payment_repo.get_payment_by_id(payment_id)
        if not payment or payment["user_id"] != user_id:
            raise NotFoundError(f"Payment '{payment_id}' not found for user '{user_id}'")
        logger.info(
            "Refund requested (not yet available): payment=%s user=%s amount=%s reason=%s",
            payment_id, user_id, amount, reason,
        )
        raise RefundNotAvailableError(
            "Refund processing is not yet available. This request has been logged for manual follow-up; "
            "no payment gateway refund integration is wired up yet.",
            details={"payment_id": payment_id, "user_id": user_id, "amount": amount},
        )
