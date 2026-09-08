from __future__ import annotations

from contextlib import AbstractAsyncContextManager
from typing import Optional

import httpx

from ...constants import api_path
from ...settings import settings


class ReportAnalysisAPIClient(AbstractAsyncContextManager):
    def __init__(
        self,
        *,
        base_url: Optional[str] = None,
        use_inprocess: bool = True,
    ) -> None:
        self._base_url = (base_url or settings.external_api_url).rstrip("/")
        self._use_inprocess = use_inprocess
        self._lifespan = None
        self._client: Optional[httpx.AsyncClient] = None

    async def __aenter__(self) -> "ReportAnalysisAPIClient":
        if self._use_inprocess:
            from ...app import create_app

            app = create_app()
            self._lifespan = app.router.lifespan_context(app)
            await self._lifespan.__aenter__()
            self._client = httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://local-fastapi",
            )
        else:
            self._client = httpx.AsyncClient(base_url=self._base_url)
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None
        if self._lifespan is not None:
            await self._lifespan.__aexit__(exc_type, exc, tb)
            self._lifespan = None

    async def _get(self, path: str, **kwargs) -> dict:
        if self._client is None:
            raise RuntimeError("ReportAnalysisAPIClient must be used as an async context manager")
        response = await self._client.get(path, **kwargs)
        response.raise_for_status()
        return response.json()

    async def get_user_profile(self, user_id: int) -> dict:
        return await self._get(api_path(f"users/{user_id}/profile"))

    async def get_questionnaire_responses(self, user_id: int) -> dict:
        return await self._get(api_path(f"questionnaire/{user_id}"))

    async def get_medications(self, user_id: int, active_only: bool = True) -> dict:
        return await self._get(
            api_path(f"questionnaire/{user_id}/medications"),
            params={"active_only": str(active_only).lower()},
        )


def make_report_analysis_api_client(
    *,
    base_url: Optional[str] = None,
    use_inprocess: bool = True,
) -> ReportAnalysisAPIClient:
    return ReportAnalysisAPIClient(base_url=base_url, use_inprocess=use_inprocess)
