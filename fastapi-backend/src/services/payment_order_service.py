from __future__ import annotations

import hashlib
import hmac
import logging
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from psycopg import AsyncConnection

from ..constants import api_path
from ..exceptions import AuthorizationError, ExternalAPIError, NotFoundError, ValidationError
from ..external.razorpay_client import get_razorpay_client
from ..repositories import JourneyRepository, PaymentRepository
from ..schemas.payments import (
    CreateOrderRequest,
    CreateOrderResponse,
    VerifyPaymentRequest,
    VerifyPaymentResponse,
)
from ..settings import settings
from .email_service import send_email
from .invoice_service import generate_invoice_pdf

logger = logging.getLogger(__name__)


class PaymentOrderService:
    def __init__(
        self,
        repo: PaymentRepository,
        conn: AsyncConnection,
        razorpay_client: Any | None = None,
        razorpay_key_secret: str | None = None,
    ):
        self.repo = repo
        self.conn = conn
        self.razorpay_key_secret = razorpay_key_secret if razorpay_key_secret is not None else settings.RAZORPAY_KEY_SECRET
        self.razorpay_client = razorpay_client if razorpay_client is not None else get_razorpay_client()

    async def create_order(self, req: CreateOrderRequest) -> CreateOrderResponse:
        logger.info("Creating Razorpay order: user=%s plan=%s amount=%s", req.user_id, req.plan_id, req.amount)

        try:
            if not self.razorpay_client or not self.razorpay_key_secret:
                logger.error("Razorpay credentials not configured")
                return self._failure_order_response(req.currency)

            try:
                user_id = int(req.user_id)
                plan_id = int(req.plan_id)
            except ValueError:
                logger.warning("Invalid create-order identifiers: user=%s plan=%s", req.user_id, req.plan_id)
                return self._failure_order_response(req.currency)

            user_plan = await self.repo.get_user_plan_payment_details(plan_id)
            if not user_plan:
                logger.warning("User plan not found: %s", plan_id)
                return self._failure_order_response(req.currency)

            if int(user_plan["user_id"]) != user_id:
                logger.warning(
                    "Create-order user/user-plan mismatch: user=%s user_plan=%s owner=%s",
                    user_id,
                    plan_id,
                    user_plan["user_id"],
                )
                return self._failure_order_response(req.currency)

            if user_plan.get("user_plan_status") != "pending_payment":
                logger.warning(
                    "Create-order rejected for non-payable user plan: user=%s user_plan=%s status=%s",
                    user_id,
                    plan_id,
                    user_plan.get("user_plan_status"),
                )
                return self._failure_order_response(req.currency)

            amount_inr = self._decimal_amount(user_plan["price_inr"])
            amount_paise = self._amount_to_paise(amount_inr)
            if amount_paise != req.amount * 100:
                logger.warning(
                    "Ignoring client payment amount mismatch: user=%s user_plan=%s client=%s server=%s",
                    user_id,
                    plan_id,
                    req.amount,
                    amount_inr,
                )

            receipt_id = f"receipt_{user_id}_{plan_id}_{int(datetime.now().timestamp())}"
            razorpay_order = await self.razorpay_client.create_order(
                {
                    "amount": amount_paise,
                    "currency": req.currency,
                    "receipt": receipt_id,
                    "payment_capture": 1,
                    "notes": {
                        "userId": req.user_id,
                        "planId": req.plan_id,
                        "type": req.type,
                        **(req.notes or {}),
                    },
                },
            )

            order_id = razorpay_order["id"]
            logger.info("Razorpay order created: %s", order_id)

            await self.repo.record_payment(
                user_id=user_id,
                user_plan_id=plan_id,
                amount_inr=float(amount_inr),
                razorpay_order_id=order_id,
            )

            logger.info("Order recorded in DB: %s", order_id)

            return CreateOrderResponse(
                success=True,
                order_id=order_id,
                amount=amount_paise,
                currency=req.currency,
                receipt=receipt_id,
                planDetails={
                    "id": str(user_plan["plan_id"]),
                    "userPlanId": req.plan_id,
                    "name": user_plan["name"] or f"Revival360 Plan {user_plan['plan_id']}",
                    "description": "Subscription Plan",
                    "price": float(amount_inr),
                    "period": "monthly",
                    "features": user_plan.get("features") or [],
                    "validUntil": (datetime.now() + timedelta(days=int(user_plan["duration_days"] or 30))).isoformat(),
                },
            )

        except Exception as exc:
            logger.error("Failed to create order: %s", exc, exc_info=True)
            return self._failure_order_response(req.currency)

    async def verify_payment(self, req: VerifyPaymentRequest) -> VerifyPaymentResponse:
        logger.info("Verifying payment: order=%s payment=%s user=%s", req.order_id, req.payment_id, req.user_id)

        try:
            if not self.razorpay_key_secret:
                logger.error("Razorpay secret is not configured")
                raise ExternalAPIError(
                    "Payment verification is not configured",
                    details={"reason": "RAZORPAY_KEY_SECRET missing"},
                )

            try:
                user_id = int(req.user_id)
            except ValueError as e:
                raise ValidationError("Invalid user_id", details={"user_id": req.user_id}) from e

            self._verify_signature(req)
            logger.info("Signature verified for payment %s", req.payment_id)

            payment = await self.repo.update_payment(
                razorpay_order_id=req.order_id,
                status="captured",
                razorpay_payment_id=req.payment_id,
                razorpay_signature=req.signature,
            )

            if not payment:
                logger.warning("Payment record not found: %s", req.order_id)
                raise NotFoundError("Payment not found", details={"order_id": req.order_id})

            if int(payment["user_id"]) != user_id:
                logger.warning(
                    "Payment/user mismatch: order=%s payment_user=%s request_user=%s",
                    req.order_id,
                    payment["user_id"],
                    user_id,
                )
                raise AuthorizationError(
                    "Payment does not belong to this user",
                    details={"order_id": req.order_id},
                )

            user_plan_id = payment.get("user_plan_id")
            logger.info(
                "Payment updated in DB: user=%s plan=%s amount=%s",
                user_id,
                user_plan_id,
                payment.get("amount_inr"),
            )

            user_data = await self._get_invoice_user_data(user_id)
            await self._send_payment_emails(req, payment, user_data, user_plan_id)

            activated_plan = await self.repo.activate_user_plan(user_plan_id)
            if not activated_plan:
                raise NotFoundError("User plan not found", details={"user_plan_id": user_plan_id})
            await JourneyRepository.complete_milestone(self.conn, user_id, "plan_subscribed")
            logger.info("Subscription activated: user=%s plan=%s", user_id, user_plan_id)

            now = datetime.now()
            return VerifyPaymentResponse(
                success=True,
                verified=True,
                message="Payment verified and subscription activated",
                transaction_id=req.payment_id,
                orderDetails={
                    "orderId": req.order_id,
                    "paymentId": req.payment_id,
                    "planId": str(user_plan_id),
                    "planName": f"Plan {user_plan_id}",
                    "amount": payment.get("amount_inr", 0),
                    "currency": "INR",
                    "status": "captured",
                    "paidAt": now.isoformat(),
                    "validFrom": now.isoformat(),
                    "validUntil": (now + timedelta(days=30)).isoformat(),
                    "invoiceUrl": f"/api{api_path(f'payments/invoice/{req.order_id}')}",
                },
            )

        except (ValidationError, NotFoundError, AuthorizationError, ExternalAPIError):
            raise
        except Exception as exc:
            logger.error("Failed to verify payment: %s", exc, exc_info=True)
            raise ExternalAPIError(
                "Payment verification failed",
                details={"order_id": req.order_id},
            ) from exc

    def _verify_signature(self, req: VerifyPaymentRequest) -> None:
        message = f"{req.order_id}|{req.payment_id}"
        expected_signature = hmac.new(
            self.razorpay_key_secret.encode(),
            message.encode(),
            hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(expected_signature, req.signature):
            logger.warning("Signature mismatch for payment %s", req.payment_id)
            raise ValidationError(
                "Signature verification failed",
                details={"order_id": req.order_id, "payment_id": req.payment_id},
            )

    async def _get_invoice_user_data(self, user_id: int) -> dict[str, Any]:
        user_row = await self.repo.get_user_for_invoice(user_id)
        if not user_row:
            raise NotFoundError("User not found", details={"user_id": user_id})

        return {
            "id": user_row["id"],
            "email": user_row["email"],
            "name": (
                f"{user_row.get('first_name', '')} {user_row.get('last_name', '')}".strip()
                or "Customer"
            ),
        }

    async def _send_payment_emails(
        self,
        req: VerifyPaymentRequest,
        payment: dict[str, Any],
        user_data: dict[str, Any],
        user_plan_id: int,
    ) -> str:
        invoice_buffer = generate_invoice_pdf(payment, user_data)
        invoice_filename = f"invoice_{req.order_id}_{datetime.now().strftime('%Y%m%d')}.pdf"
        logger.info("Invoice PDF generated: %s", invoice_filename)

        try:
            invoice_buffer.seek(0)
            await send_email(
                to=user_data["email"],
                subject=f"Payment Confirmed - {settings.COMPANY_NAME} Subscription",
                body=f"""
                <h2>Payment Confirmed!</h2>
                <p>Hi {user_data['name']},</p>
                <p>Your payment of <b>INR {payment.get('amount_inr')}</b> has been successfully processed.</p>
                <p>
                    <b>Transaction ID:</b> {req.payment_id}<br>
                    <b>Order ID:</b> {req.order_id}<br>
                    <b>Date:</b> {datetime.now().strftime('%B %d, %Y')}
                </p>
                <p>Your {settings.COMPANY_NAME} subscription is now active. Please find the invoice attached.</p>
                <p><small>Support: {settings.SUPPORT_EMAIL}</small></p>
                """,
                attachment=invoice_buffer,
                attachment_filename=invoice_filename,
            )
            logger.info("Customer email attempted for %s", user_data["email"])

            invoice_buffer.seek(0)
            await send_email(
                to=settings.ADMIN_EMAIL,
                subject=f"New Payment Received - User {payment['user_id']}",
                body=f"""
                <h2>New Payment Received</h2>
                <p>
                    <b>User ID:</b> {payment['user_id']}<br>
                    <b>User Email:</b> {user_data['email']}<br>
                    <b>User Name:</b> {user_data['name']}<br>
                    <b>Amount:</b> INR {payment.get('amount_inr')}<br>
                    <b>Plan ID:</b> {user_plan_id}<br>
                    <b>Transaction ID:</b> {req.payment_id}<br>
                    <b>Order ID:</b> {req.order_id}<br>
                    <b>Timestamp:</b> {datetime.now().isoformat()}
                </p>
                """,
                attachment=invoice_buffer,
                attachment_filename=invoice_filename,
            )
            logger.info("Admin email attempted for %s", settings.ADMIN_EMAIL)
        except Exception as exc:
            logger.error("Email sending failed (non-blocking): %s", exc)

        return invoice_filename

    @staticmethod
    def _failure_order_response(currency: str = "INR") -> CreateOrderResponse:
        return CreateOrderResponse(
            success=False,
            order_id="",
            amount=0,
            currency=currency,
            receipt="",
            planDetails={},
        )

    @staticmethod
    def _decimal_amount(value: Any) -> Decimal:
        return Decimal(str(value))

    @staticmethod
    def _amount_to_paise(amount_inr: Decimal) -> int:
        return int((amount_inr * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
