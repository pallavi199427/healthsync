from __future__ import annotations

import hashlib
import hmac
from io import BytesIO

import pytest

from src.exceptions import AuthorizationError, NotFoundError, ValidationError
from src.schemas.payments import CreateOrderRequest, VerifyPaymentRequest
from src.services.payment_order_service import PaymentOrderService


class FakeRazorpayGateway:
    def __init__(self):
        self.created_with = None

    async def create_order(self, data: dict):
        self.created_with = data
        return {"id": "order_test_123"}


class FakePaymentRepository:
    def __init__(self):
        self.recorded_payment = None
        self.updated_payment = None
        self.activated_plan = None
        self.user_plan = {
            "user_plan_id": 9,
            "user_id": 132,
            "plan_id": 3,
            "user_plan_status": "pending_payment",
            "name": "Clinical Plan",
            "duration_days": 45,
            "price_inr": 4999,
            "features": ["coach"],
            "is_active": True,
        }
        self.payment_user_id = 132
        self.payment_row_exists = True
        self.invoice_user_exists = True
        self.activate_plan_exists = True

    async def get_user_plan_payment_details(self, user_plan_id: int):
        if not self.user_plan:
            return None
        return {**self.user_plan, "user_plan_id": user_plan_id}

    async def record_payment(self, user_id: int, user_plan_id: int, amount_inr: int, razorpay_order_id: str):
        self.recorded_payment = {
            "user_id": user_id,
            "user_plan_id": user_plan_id,
            "amount_inr": amount_inr,
            "razorpay_order_id": razorpay_order_id,
        }
        return {"id": 1, **self.recorded_payment}

    async def update_payment(
        self,
        razorpay_order_id: str,
        status: str,
        razorpay_payment_id: str | None = None,
        razorpay_signature: str | None = None,
    ):
        if not self.payment_row_exists:
            return None
        self.updated_payment = {
            "razorpay_order_id": razorpay_order_id,
            "status": status,
            "razorpay_payment_id": razorpay_payment_id,
            "razorpay_signature": razorpay_signature,
        }
        return {
            "id": 1,
            "user_id": self.payment_user_id,
            "user_plan_id": 9,
            "razorpay_order_id": razorpay_order_id,
            "razorpay_payment_id": razorpay_payment_id,
            "amount_inr": 4999,
            "status": status,
        }

    async def get_user_for_invoice(self, user_id: int):
        if not self.invoice_user_exists:
            return None
        return {
            "id": user_id,
            "email": "patient@example.com",
            "first_name": "Arjun",
            "last_name": "Patel",
        }

    async def activate_user_plan(self, user_plan_id: int):
        if not self.activate_plan_exists:
            return None
        self.activated_plan = user_plan_id
        return {"id": user_plan_id, "status": "active"}


def _signature(secret: str, order_id: str, payment_id: str) -> str:
    return hmac.new(secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()


@pytest.mark.asyncio
async def test_create_order_calls_razorpay_and_records_payment():
    repo = FakePaymentRepository()
    razorpay_client = FakeRazorpayGateway()
    service = PaymentOrderService(repo, conn=None, razorpay_client=razorpay_client, razorpay_key_secret="secret")

    response = await service.create_order(
        CreateOrderRequest(user_id="132", plan_id="9", amount=1, notes={"source": "android"})
    )

    assert response.success is True
    assert response.order_id == "order_test_123"
    assert response.amount == 499900
    assert response.planDetails["id"] == "3"
    assert response.planDetails["userPlanId"] == "9"
    assert response.planDetails["price"] == 4999.0
    assert razorpay_client.created_with["amount"] == 499900
    assert razorpay_client.created_with["notes"]["source"] == "android"
    assert repo.recorded_payment == {
        "user_id": 132,
        "user_plan_id": 9,
        "amount_inr": 4999.0,
        "razorpay_order_id": "order_test_123",
    }


@pytest.mark.asyncio
async def test_create_order_returns_failure_for_invalid_identifiers():
    service = PaymentOrderService(
        FakePaymentRepository(),
        conn=None,
        razorpay_client=FakeRazorpayGateway(),
        razorpay_key_secret="secret",
    )

    response = await service.create_order(CreateOrderRequest(user_id="bad", plan_id="9", amount=4999))

    assert response.success is False
    assert response.order_id == ""


@pytest.mark.asyncio
async def test_create_order_returns_failure_when_user_plan_missing():
    repo = FakePaymentRepository()
    repo.user_plan = None
    service = PaymentOrderService(repo, conn=None, razorpay_client=FakeRazorpayGateway(), razorpay_key_secret="secret")

    response = await service.create_order(CreateOrderRequest(user_id="132", plan_id="9", amount=4999))

    assert response.success is False
    assert response.order_id == ""


@pytest.mark.asyncio
async def test_create_order_returns_failure_when_user_plan_belongs_to_different_user():
    repo = FakePaymentRepository()
    repo.user_plan["user_id"] = 999
    service = PaymentOrderService(repo, conn=None, razorpay_client=FakeRazorpayGateway(), razorpay_key_secret="secret")

    response = await service.create_order(CreateOrderRequest(user_id="132", plan_id="9", amount=4999))

    assert response.success is False
    assert response.order_id == ""


@pytest.mark.asyncio
async def test_create_order_returns_failure_when_user_plan_not_pending_payment():
    repo = FakePaymentRepository()
    repo.user_plan["user_plan_status"] = "active"
    service = PaymentOrderService(repo, conn=None, razorpay_client=FakeRazorpayGateway(), razorpay_key_secret="secret")

    response = await service.create_order(CreateOrderRequest(user_id="132", plan_id="9", amount=4999))

    assert response.success is False
    assert response.order_id == ""


@pytest.mark.asyncio
async def test_verify_payment_rejects_bad_signature():
    service = PaymentOrderService(FakePaymentRepository(), conn=None, razorpay_client=None, razorpay_key_secret="secret")

    with pytest.raises(ValidationError, match="Signature verification failed"):
        await service.verify_payment(
            VerifyPaymentRequest(
                order_id="order_test_123",
                payment_id="pay_test_123",
                signature="bad",
                user_id="132",
            )
        )


@pytest.mark.asyncio
async def test_verify_payment_raises_when_payment_row_missing():
    repo = FakePaymentRepository()
    repo.payment_row_exists = False
    service = PaymentOrderService(repo, conn=None, razorpay_client=None, razorpay_key_secret="secret")

    with pytest.raises(NotFoundError, match="Payment not found"):
        await service.verify_payment(
            VerifyPaymentRequest(
                order_id="order_test_123",
                payment_id="pay_test_123",
                signature=_signature("secret", "order_test_123", "pay_test_123"),
                user_id="132",
            )
        )


@pytest.mark.asyncio
async def test_verify_payment_raises_when_payment_belongs_to_different_user():
    repo = FakePaymentRepository()
    repo.payment_user_id = 999
    service = PaymentOrderService(repo, conn=None, razorpay_client=None, razorpay_key_secret="secret")

    with pytest.raises(AuthorizationError, match="Payment does not belong"):
        await service.verify_payment(
            VerifyPaymentRequest(
                order_id="order_test_123",
                payment_id="pay_test_123",
                signature=_signature("secret", "order_test_123", "pay_test_123"),
                user_id="132",
            )
        )


@pytest.mark.asyncio
async def test_verify_payment_raises_when_invoice_user_missing():
    repo = FakePaymentRepository()
    repo.invoice_user_exists = False
    service = PaymentOrderService(repo, conn=None, razorpay_client=None, razorpay_key_secret="secret")

    with pytest.raises(NotFoundError, match="User not found"):
        await service.verify_payment(
            VerifyPaymentRequest(
                order_id="order_test_123",
                payment_id="pay_test_123",
                signature=_signature("secret", "order_test_123", "pay_test_123"),
                user_id="132",
            )
        )


@pytest.mark.asyncio
async def test_verify_payment_raises_when_user_plan_missing_after_capture(monkeypatch):
    repo = FakePaymentRepository()
    repo.activate_plan_exists = False
    service = PaymentOrderService(repo, conn=None, razorpay_client=None, razorpay_key_secret="secret")

    async def fake_send_email(**kwargs):
        return None

    monkeypatch.setattr("src.services.payment_order_service.send_email", fake_send_email)
    monkeypatch.setattr(
        "src.services.payment_order_service.generate_invoice_pdf",
        lambda payment, user: BytesIO(b"invoice"),
    )

    with pytest.raises(NotFoundError, match="User plan not found"):
        await service.verify_payment(
            VerifyPaymentRequest(
                order_id="order_test_123",
                payment_id="pay_test_123",
                signature=_signature("secret", "order_test_123", "pay_test_123"),
                user_id="132",
            )
        )


@pytest.mark.asyncio
async def test_verify_payment_updates_payment_and_activates_plan(monkeypatch):
    repo = FakePaymentRepository()
    service = PaymentOrderService(repo, conn=None, razorpay_client=None, razorpay_key_secret="secret")

    async def fake_send_email(**kwargs):
        return None

    async def fake_complete_milestone(conn, user_id, milestone_key):
        return None

    monkeypatch.setattr("src.services.payment_order_service.send_email", fake_send_email)
    monkeypatch.setattr(
        "src.services.payment_order_service.generate_invoice_pdf",
        lambda payment, user: BytesIO(b"invoice"),
    )
    monkeypatch.setattr(
        "src.services.payment_order_service.JourneyRepository.complete_milestone",
        fake_complete_milestone,
    )

    response = await service.verify_payment(
        VerifyPaymentRequest(
            order_id="order_test_123",
            payment_id="pay_test_123",
            signature=_signature("secret", "order_test_123", "pay_test_123"),
            user_id="132",
        )
    )

    assert response.success is True
    assert response.verified is True
    assert response.orderDetails["planId"] == "9"
    assert repo.updated_payment["status"] == "captured"
    assert repo.activated_plan == 9


@pytest.mark.asyncio
async def test_verify_payment_still_succeeds_when_email_fails(monkeypatch):
    repo = FakePaymentRepository()
    service = PaymentOrderService(repo, conn=None, razorpay_client=None, razorpay_key_secret="secret")

    async def fake_send_email(**kwargs):
        raise RuntimeError("smtp down")

    async def fake_complete_milestone(conn, user_id, milestone_key):
        return None

    monkeypatch.setattr("src.services.payment_order_service.send_email", fake_send_email)
    monkeypatch.setattr(
        "src.services.payment_order_service.generate_invoice_pdf",
        lambda payment, user: BytesIO(b"invoice"),
    )
    monkeypatch.setattr(
        "src.services.payment_order_service.JourneyRepository.complete_milestone",
        fake_complete_milestone,
    )

    response = await service.verify_payment(
        VerifyPaymentRequest(
            order_id="order_test_123",
            payment_id="pay_test_123",
            signature=_signature("secret", "order_test_123", "pay_test_123"),
            user_id="132",
        )
    )

    assert response.success is True
    assert repo.activated_plan == 9
