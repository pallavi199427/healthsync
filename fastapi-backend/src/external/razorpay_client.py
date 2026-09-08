from __future__ import annotations

from typing import Any

import razorpay
from starlette.concurrency import run_in_threadpool

from ..settings import settings


class RazorpayClient:
    def __init__(self, key_id: str, key_secret: str):
        self._client = razorpay.Client(auth=(key_id, key_secret))

    async def create_order(self, data: dict[str, Any]) -> dict[str, Any]:
        return await run_in_threadpool(self._client.order.create, data=data)


def get_razorpay_client() -> RazorpayClient | None:
    if not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
        return None
    return RazorpayClient(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)
