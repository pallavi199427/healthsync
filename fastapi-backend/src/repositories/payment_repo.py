from __future__ import annotations

import json

from .base import BaseRepository
from .journey import JourneyRepository


class PaymentRepository(BaseRepository):

    async def get_user_for_invoice(self, user_id: int) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT id, email, first_name, last_name FROM users WHERE id = %s",
                (user_id,),
            )
            return await cur.fetchone()

    # --- Support queue (cross-patient aggregates for program_admin) ---

    async def count_unpaid_plans(self) -> int:
        async with self.conn.cursor() as cur:
            await cur.execute("SELECT count(*) AS n FROM user_plans WHERE status = 'pending_payment'")
            row = await cur.fetchone()
            return row["n"] if row else 0

    async def count_pending_kit_orders(self) -> int:
        async with self.conn.cursor() as cur:
            await cur.execute("SELECT count(*) AS n FROM kit_orders WHERE status IN ('pending', 'dispatched')")
            row = await cur.fetchone()
            return row["n"] if row else 0

    async def count_pending_blood_tests(self) -> int:
        async with self.conn.cursor() as cur:
            await cur.execute("SELECT count(*) AS n FROM blood_tests WHERE status IN ('order_placed', 'scheduled')")
            row = await cur.fetchone()
            return row["n"] if row else 0

    async def count_failed_payments(self) -> int:
        async with self.conn.cursor() as cur:
            await cur.execute("SELECT count(*) AS n FROM payments WHERE status = 'failed'")
            row = await cur.fetchone()
            return row["n"] if row else 0

    async def list_unpaid_plan_items(self) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT up.user_id, p.display_name, up.created_at AS pending_since
                FROM user_plans up
                LEFT JOIN user_profiles p ON p.user_id = up.user_id
                WHERE up.status = 'pending_payment'
                ORDER BY up.created_at ASC
                """
            )
            return await cur.fetchall()

    async def list_pending_kit_order_items(self) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT k.user_id, p.display_name, k.status, k.created_at AS pending_since
                FROM kit_orders k
                LEFT JOIN user_profiles p ON p.user_id = k.user_id
                WHERE k.status IN ('pending', 'dispatched')
                ORDER BY k.created_at ASC
                """
            )
            return await cur.fetchall()

    async def list_pending_blood_test_items(self) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT b.user_id, p.display_name, b.status, b.created_at AS pending_since
                FROM blood_tests b
                LEFT JOIN user_profiles p ON p.user_id = b.user_id
                WHERE b.status IN ('order_placed', 'scheduled')
                ORDER BY b.created_at ASC
                """
            )
            return await cur.fetchall()

    async def list_failed_payment_items(self) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT pay.user_id, p.display_name, pay.amount_inr, pay.created_at AS pending_since
                FROM payments pay
                LEFT JOIN user_profiles p ON p.user_id = pay.user_id
                WHERE pay.status = 'failed'
                ORDER BY pay.created_at ASC
                """
            )
            return await cur.fetchall()

    async def get_active_plan_for_user(self, user_id: int) -> dict | None:
        """Most recent user_plan for a patient (any status), joined with plan details."""
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    up.id AS user_plan_id,
                    up.user_id,
                    up.plan_id,
                    up.status AS user_plan_status,
                    up.started_at,
                    up.expires_at,
                    p.name,
                    p.duration_days,
                    p.price_inr,
                    p.features
                FROM user_plans up
                JOIN plans p ON p.id = up.plan_id
                WHERE up.user_id = %s
                ORDER BY up.created_at DESC
                LIMIT 1
                """,
                (user_id,),
            )
            return await cur.fetchone()

    async def list_payments_for_user(self, user_id: int) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id, user_id, user_plan_id, razorpay_order_id, razorpay_payment_id,
                       amount_inr, payment_method, note, status, paid_at, created_at
                FROM payments
                WHERE user_id = %s
                ORDER BY created_at DESC
                """,
                (user_id,),
            )
            return await cur.fetchall()

    async def get_payment_by_id(self, payment_id: int) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT id, user_id, amount_inr, status FROM payments WHERE id = %s",
                (payment_id,),
            )
            return await cur.fetchone()

    async def list_kit_orders_for_user(self, user_id: int) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id, user_id, user_plan_id, status, is_replacement,
                       courier_name, tracking_number, tracking_url,
                       dispatched_at, delivered_at, created_at
                FROM kit_orders
                WHERE user_id = %s
                ORDER BY created_at DESC
                """,
                (user_id,),
            )
            return await cur.fetchall()

    async def list_calls_for_user(self, user_id: int, call_type: str | None = None) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id, user_id, user_plan_id, call_type, status, scheduled_at,
                       completed_at, duration_minutes, caller_name, outcome, notes, created_at
                FROM calls
                WHERE user_id = %s AND (%s::text IS NULL OR call_type = %s)
                ORDER BY created_at DESC
                """,
                (user_id, call_type, call_type),
            )
            return await cur.fetchall()

    async def list_blood_tests_for_user(self, user_id: int) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id, user_id, user_plan_id, test_sequence, vendor_name, test_panel,
                       status, scheduled_at, collected_at, notes, collection_address, created_at
                FROM blood_tests
                WHERE user_id = %s
                ORDER BY created_at DESC
                """,
                (user_id,),
            )
            return await cur.fetchall()

    async def get_user_plan_payment_details(self, user_plan_id: int) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    up.id AS user_plan_id,
                    up.user_id,
                    up.plan_id,
                    up.status AS user_plan_status,
                    p.name,
                    p.duration_days,
                    p.price_inr,
                    p.features,
                    p.is_active
                FROM user_plans up
                JOIN plans p ON p.id = up.plan_id
                WHERE up.id = %s AND p.is_active = TRUE
                """,
                (user_plan_id,),
            )
            return await cur.fetchone()

    # --- Plans ---

    async def list_plans(self) -> list[dict]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT id, name, duration_days, price_inr, features, is_active, created_at "
                "FROM plans WHERE is_active = TRUE ORDER BY price_inr"
            )
            return await cur.fetchall()

    async def create_user_plan(self, user_id: int, plan_id: int, reason: str | None = None) -> dict:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO user_plans (user_id, plan_id, status, last_action_reason)
                VALUES (%s, %s, 'pending_payment', %s)
                RETURNING id, user_id, plan_id, status, started_at, expires_at, created_at
                """,
                (user_id, plan_id, reason),
            )
            row = await cur.fetchone()
            # Milestone trigger fires on INSERT — unlock plan_subscribed
            await JourneyRepository.update_milestone_status(
                self.conn, user_id, "plan_subscribed", "IN_PROGRESS"
            )
            return row

    async def activate_user_plan(self, user_plan_id: int, reason: str | None = None) -> dict:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE user_plans up
                SET status = 'active',
                    started_at = now(),
                    expires_at = now() + (p.duration_days || ' days')::interval,
                    last_action_reason = COALESCE(%s, up.last_action_reason)
                FROM plans p
                WHERE up.plan_id = p.id AND up.id = %s
                RETURNING up.id, up.user_id, up.status, up.started_at, up.expires_at
                """,
                (reason, user_plan_id),
            )
            return await cur.fetchone()

    async def expire_user_plan(self, user_plan_id: int, reason: str | None = None) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE user_plans
                SET status = 'expired', last_action_reason = COALESCE(%s, last_action_reason)
                WHERE id = %s
                RETURNING user_id
                """,
                (reason, user_plan_id),
            )
            row = await cur.fetchone()
            if row:
                # Lock all milestones for an expired plan (optional business rule)
                await cur.execute(
                    "UPDATE journey_milestones SET status = 'LOCKED' WHERE user_id = %s AND status != 'COMPLETED'",
                    (row["user_id"],),
                )

    # --- Payments ---

    async def record_payment(
        self,
        user_id: int,
        user_plan_id: int,
        amount_inr: float,
        razorpay_order_id: str,
        status: str = "created",
    ) -> dict:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO payments (user_id, user_plan_id, razorpay_order_id, amount_inr, status)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING id, user_id, user_plan_id, razorpay_order_id, amount_inr, status, created_at
                """,
                (user_id, user_plan_id, razorpay_order_id, amount_inr, status),
            )
            row = await cur.fetchone()
            await JourneyRepository.update_milestone_status(
                self.conn, user_id, "plan_subscribed", "IN_PROGRESS"
            )
            return row

    async def record_manual_payment(
        self,
        user_id: int,
        user_plan_id: int,
        amount_inr: float,
        payment_method: str,
        note: str | None,
        razorpay_order_id: str,
    ) -> dict:
        """
        Records an already-settled offline/manual payment (cash, bank transfer, etc.)
        against a plan — distinct from record_payment(), which creates a
        pending Razorpay-flow row. Sets status='captured' and paid_at=now() directly.
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO payments (
                    user_id, user_plan_id, razorpay_order_id, amount_inr,
                    payment_method, note, status, paid_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, 'captured', now())
                RETURNING id, user_id, user_plan_id, amount_inr, payment_method, note, status, paid_at, created_at
                """,
                (user_id, user_plan_id, razorpay_order_id, amount_inr, payment_method, note),
            )
            row = await cur.fetchone()
            await JourneyRepository.update_milestone_status(
                self.conn, user_id, "plan_subscribed", "IN_PROGRESS"
            )
            return row

    async def update_payment(
        self,
        razorpay_order_id: str,
        status: str,
        razorpay_payment_id: str | None = None,
        razorpay_signature: str | None = None,
        payment_method: str | None = None,
        raw_webhook: dict | None = None,
    ) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE payments SET
                    status = %s,
                    razorpay_payment_id = COALESCE(%s, razorpay_payment_id),
                    razorpay_signature  = COALESCE(%s, razorpay_signature),
                    payment_method      = COALESCE(%s, payment_method),
                    raw_webhook         = COALESCE(%s::jsonb, raw_webhook),
                    paid_at             = CASE WHEN %s = 'captured' THEN now() ELSE paid_at END
                WHERE razorpay_order_id = %s
                RETURNING
                    id,
                    user_id,
                    user_plan_id,
                    razorpay_order_id,
                    razorpay_payment_id,
                    amount_inr,
                    status
                """,
                (
                    status,
                    razorpay_payment_id,
                    razorpay_signature,
                    payment_method,
                    json.dumps(raw_webhook) if raw_webhook else None,
                    status,
                    razorpay_order_id,
                ),
            )
            return await cur.fetchone()

    # --- Kit Orders ---

    async def create_kit_order(
        self,
        user_id: int,
        user_plan_id: int,
        address_snapshot: dict | None = None,
        is_replacement: bool = False,
    ) -> dict:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO kit_orders (user_id, user_plan_id, status, is_replacement, address_snapshot)
                VALUES (%s, %s, 'pending', %s, %s::jsonb)
                RETURNING id, user_id, user_plan_id, status, is_replacement, created_at
                """,
                (
                    user_id,
                    user_plan_id,
                    is_replacement,
                    json.dumps(address_snapshot) if address_snapshot else None,
                ),
            )
            row = await cur.fetchone()
            if not is_replacement:
                await JourneyRepository.complete_milestone(self.conn, user_id, "plan_subscribed")
                await JourneyRepository.update_milestone_status(
                    self.conn, user_id, "logistics", "IN_PROGRESS",
                    meta={"logistics": {"status": "ordered"}},
                )
            return row

    async def get_kit_order_by_id(self, kit_order_id: int) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT id, user_id, status FROM kit_orders WHERE id = %s",
                (kit_order_id,),
            )
            return await cur.fetchone()

    async def update_kit_order(
        self,
        kit_order_id: int,
        status: str,
        courier_name: str | None = None,
        tracking_number: str | None = None,
        tracking_url: str | None = None,
    ) -> dict:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE kit_orders SET
                    status          = %s,
                    courier_name    = COALESCE(%s, courier_name),
                    tracking_number = COALESCE(%s, tracking_number),
                    tracking_url    = COALESCE(%s, tracking_url),
                    dispatched_at   = CASE WHEN %s = 'dispatched' THEN now() ELSE dispatched_at END,
                    delivered_at    = CASE WHEN %s = 'delivered'  THEN now() ELSE delivered_at  END
                WHERE id = %s
                RETURNING id, user_id, status, tracking_number, tracking_url
                """,
                (status, courier_name, tracking_number, tracking_url, status, status, kit_order_id),
            )
            row = await cur.fetchone()
            if row:
                user_id = row["user_id"]
                if status == "dispatched":
                    await JourneyRepository.merge_milestone_meta(
                        self.conn, user_id, "logistics",
                        {"logistics": {"status": "shipped", "shipmentId": row.get("tracking_number"), "trackingUrl": row.get("tracking_url")}},
                    )
                elif status == "delivered":
                    await JourneyRepository.complete_milestone(self.conn, user_id, "logistics")
                    await JourneyRepository.merge_milestone_meta(
                        self.conn, user_id, "logistics",
                        {"logistics": {"status": "delivered"}},
                    )
            return row

    async def create_call(
        self,
        user_id: int,
        user_plan_id: int,
        call_type: str = "welcome_call",
        scheduled_at=None,
        created_by: str | None = None,
    ) -> dict:
        status = "scheduled" if scheduled_at else "pending"
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO calls (user_id, user_plan_id, call_type, status, scheduled_at, created_by)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id, user_id, user_plan_id, call_type, status, scheduled_at, created_at
                """,
                (user_id, user_plan_id, call_type, status, scheduled_at, created_by),
            )
            row = await cur.fetchone()
            await JourneyRepository.update_milestone_status(
                self.conn, user_id, call_type, "IN_PROGRESS",
                meta={"call": {"status": status}},
            )
            return row

    async def get_call_by_id(self, call_id: int) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT id, user_id, call_type, status FROM calls WHERE id = %s",
                (call_id,),
            )
            return await cur.fetchone()

    async def mark_call_done(
        self,
        call_id: int,
        outcome: str | None = None,
        notes: str | None = None,
        duration_minutes: int | None = None,
        caller_name: str | None = None,
    ) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE calls SET
                    status           = 'completed',
                    completed_at     = now(),
                    outcome          = COALESCE(%s, outcome),
                    notes            = COALESCE(%s, notes),
                    duration_minutes = COALESCE(%s, duration_minutes),
                    caller_name      = COALESCE(%s, caller_name),
                    updated_at       = now()
                WHERE id = %s
                RETURNING id, user_id, call_type, status, outcome, notes, duration_minutes, caller_name
                """,
                (outcome, notes, duration_minutes, caller_name, call_id),
            )
            row = await cur.fetchone()
            if row:
                user_id, call_type = row["user_id"], row["call_type"]
                await JourneyRepository.complete_milestone(self.conn, user_id, call_type)
                await JourneyRepository.merge_milestone_meta(
                    self.conn, user_id, call_type,
                    {"call": {"status": "completed", "outcome": row.get("outcome")}},
                )
            return row

    async def mark_call_not_done(self, call_id: int, reason: str | None = None) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE calls SET
                    status       = 'pending',
                    completed_at = NULL,
                    outcome      = NULL,
                    updated_at   = now()
                WHERE id = %s
                RETURNING id, user_id, call_type, status
                """,
                (call_id,),
            )
            row = await cur.fetchone()
            if row:
                user_id, call_type = row["user_id"], row["call_type"]
                await JourneyRepository.update_milestone_status(
                    self.conn, user_id, call_type, "ACTION_REQUIRED",
                    meta={"call": {"status": "pending"}},
                    audit_reason=reason,
                )
            return row

    # --- Blood Tests ---

    async def place_blood_test_order(
        self,
        user_id: int,
        user_plan_id: int,
        vendor_name: str,
        vendor_order_id: str | None = None,
        vendor_user_id: str | None = None,
        plan_name: str | None = None,
        test_panel: list | None = None,
        test_sequence: int = 1,
        scheduled_at=None,
        collection_address: dict | None = None,
    ) -> dict:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO blood_tests (
                    user_id, user_plan_id, test_sequence,
                    vendor_name, vendor_order_id, vendor_user_id, plan_name, test_panel,
                    scheduled_at, collection_address, status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s::jsonb, 'order_placed')
                RETURNING id, user_id, user_plan_id, test_sequence, vendor_name, status, scheduled_at, created_at
                """,
                (
                    user_id, user_plan_id, test_sequence,
                    vendor_name, vendor_order_id, vendor_user_id, plan_name,
                    json.dumps(test_panel) if test_panel else None,
                    scheduled_at,
                    json.dumps(collection_address) if collection_address else None,
                ),
            )
            row = await cur.fetchone()
            appointment_ts = None
            if row.get("scheduled_at"):
                import datetime as dt
                sa = row["scheduled_at"]
                if isinstance(sa, (dt.datetime, dt.date)):
                    appointment_ts = int(sa.timestamp() * 1000) if isinstance(sa, dt.datetime) else None
            await JourneyRepository.update_milestone_status(
                self.conn, user_id, "medical_diagnostic", "IN_PROGRESS",
                meta={"diagnostic": {"status": "scheduled", "appointmentTs": appointment_ts, "labName": vendor_name}},
            )
            return row

    async def get_blood_test_by_id(self, blood_test_id: int) -> dict | None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                "SELECT id, user_id, status FROM blood_tests WHERE id = %s",
                (blood_test_id,),
            )
            return await cur.fetchone()

    async def update_blood_test(
        self,
        blood_test_id: int,
        status: str,
        scheduled_at=None,
        collected_at=None,
        vendor_order_id: str | None = None,
        notes: str | None = None,
    ) -> dict:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE blood_tests SET
                    status          = %s,
                    scheduled_at    = COALESCE(%s, scheduled_at),
                    collected_at    = COALESCE(%s, collected_at),
                    vendor_order_id = COALESCE(%s, vendor_order_id),
                    notes           = COALESCE(%s, notes)
                WHERE id = %s
                RETURNING id, user_id, status
                """,
                (status, scheduled_at, collected_at, vendor_order_id, notes, blood_test_id),
            )
            row = await cur.fetchone()
            if row:
                user_id = row["user_id"]
                if status == "scheduled":
                    await JourneyRepository.merge_milestone_meta(
                        self.conn, user_id, "medical_diagnostic",
                        {"diagnostic": {"status": "scheduled"}},
                    )
                elif status == "sample_collected":
                    await JourneyRepository.merge_milestone_meta(
                        self.conn, user_id, "medical_diagnostic",
                        {"diagnostic": {"status": "pending_results"}},
                    )
            return row

    # --- Lab Reports ---

    async def attach_lab_report(
        self,
        user_id: int,
        blood_test_id: int,
        report_type: str = "full",
        report_url: str | None = None,
        raw_results: dict | None = None,
        hba1c: float | None = None,
        fasting_glucose: float | None = None,
    ) -> dict:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO lab_reports (
                    user_id, blood_test_id, report_type, report_url,
                    raw_results, hba1c, fasting_glucose, uploaded_at
                ) VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s, now())
                RETURNING id, user_id, blood_test_id, report_type, hba1c, fasting_glucose, created_at
                """,
                (
                    user_id, blood_test_id, report_type, report_url,
                    json.dumps(raw_results) if raw_results else None,
                    hba1c, fasting_glucose,
                ),
            )
            row = await cur.fetchone()
            if report_type == "full":
                await cur.execute(
                    "UPDATE blood_tests SET status = 'completed' WHERE id = %s",
                    (blood_test_id,),
                )
            await JourneyRepository.complete_milestone(
                self.conn, user_id, "medical_diagnostic"
            )
            await JourneyRepository.merge_milestone_meta(
                self.conn, user_id, "medical_diagnostic",
                {"diagnostic": {"status": "ready", "reportUrl": report_url, "hba1c": hba1c}},
            )
            return row
