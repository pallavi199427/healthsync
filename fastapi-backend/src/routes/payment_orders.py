"""
Payment Order Creation & Verification API.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends

from ..cognito_auth import Actor
from ..constants import api_path
from ..exceptions import AuthorizationError
from ..schemas.payments import (
    CreateOrderRequest,
    VerifyPaymentRequest,
)
from ..services.payment_order_service import PaymentOrderService
from .deps import get_actor, get_payment_order_service

router = APIRouter(prefix=api_path("payments"), tags=["payment-orders"])


@router.post("/create-order")
async def create_order(
    req: CreateOrderRequest,
    actor: Actor = Depends(get_actor),
    service: PaymentOrderService = Depends(get_payment_order_service),
):
    """Create a Razorpay order and store the local payment record."""
    if actor.kind != "patient" or req.user_id != actor.id:
        raise AuthorizationError("Cannot create an order for another user")
    return await service.create_order(req)


@router.post("/verify")
async def verify_payment(
    req: VerifyPaymentRequest,
    actor: Actor = Depends(get_actor),
    service: PaymentOrderService = Depends(get_payment_order_service),
):
    """Verify a Razorpay payment and activate the subscription."""
    if actor.kind != "patient" or req.user_id != actor.id:
        raise AuthorizationError("Cannot verify a payment for another user")
    return await service.verify_payment(req)
