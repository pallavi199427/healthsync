"""
Revival365 External API Client
Handles authentication and API calls to Revival365 services
"""
from __future__ import annotations

import time
from typing import Optional, Dict, Any
from datetime import datetime, timedelta, timezone

import httpx

from ..config import (
    REVIVAL_API_BASE_URL,
    REVIVAL_API_EMAIL,
    REVIVAL_API_PASSWORD,
    REVIVAL_API_TOKEN_CACHE_SECONDS
)


class RevivalAPIClient:
    """
    Async client for Revival365 API with token caching.

    Features:
    - Automatic token management with caching
    - Async HTTP requests using httpx
    - Error handling and retries
    """

    def __init__(self):
        self.base_url = REVIVAL_API_BASE_URL
        self.email = REVIVAL_API_EMAIL
        self.password = REVIVAL_API_PASSWORD
        self.token_cache_seconds = REVIVAL_API_TOKEN_CACHE_SECONDS

        # Token cache
        self._access_token: Optional[str] = None
        self._token_expires_at: Optional[datetime] = None

    async def _get_access_token(self) -> str:
        """
        Get access token with caching.
        Returns cached token if still valid, otherwise fetches a new one.
        """
        # Check if we have a valid cached token
        if self._access_token and self._token_expires_at:
            if datetime.now(timezone.utc) < self._token_expires_at:
                return self._access_token

        # Fetch new token
        login_url = f"{self.base_url}/admin/user/login"
        payload = {
            "email": self.email,
            "password": self.password
        }

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(login_url, json=payload)
            response.raise_for_status()
            data = response.json()

            if data.get("status") == 200 and "accessToken" in data.get("content", {}):
                self._access_token = data["content"]["accessToken"]
                # Set expiry time (14 minutes for 15-minute tokens to be safe)
                self._token_expires_at = datetime.now(timezone.utc) + timedelta(seconds=self.token_cache_seconds)
                return self._access_token
            else:
                raise Exception(f"Login failed: {data.get('statusMessage', 'Unknown error')}")

    async def get_user_profile(self, user_id: int) -> Dict[str, Any]:
        """
        Fetch user profile from Revival365 API.

        Args:
            user_id: The user ID to fetch profile for

        Returns:
            Dict containing profile data

        Raises:
            httpx.HTTPError: If the request fails
            Exception: If the API returns an error status
        """
        token = await self._get_access_token()

        headers = {"Authorization": f"Bearer {token}"}
        url = f"{self.base_url}/user/getProfile/{user_id}"

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
            data = response.json()

            if data.get("status") == 200:
                return data.get("content", {})
            else:
                raise Exception(f"Profile fetch failed: {data.get('statusMessage', 'Unknown error')}")

    async def get_patient_medications(self, patient_id: int) -> list[Dict[str, Any]]:
        """
        Fetch patient medications from Revival365 API.

        Args:
            patient_id: The patient ID to fetch medications for

        Returns:
            List of medication dictionaries
        """
        token = await self._get_access_token()

        headers = {"Authorization": f"Bearer {token}"}
        url = f"{self.base_url}/medications/list/{patient_id}"

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
            data = response.json()

            if data.get("status") == 200:
                return data.get("content", [])
            else:
                raise Exception(f"Medications fetch failed: {data.get('statusMessage', 'Unknown error')}")

    async def get_patient_glucose(self, doctor_id: int, patient_id: int) -> list[Dict[str, Any]]:
        """
        Fetch patient glucose data from Revival365 API.

        Args:
            doctor_id: The doctor ID
            patient_id: The patient ID

        Returns:
            List of glucose data dictionaries
        """
        token = await self._get_access_token()

        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json"
        }
        payload = {
            "doctorId": str(doctor_id),
            "patientId": int(patient_id)
        }
        url = f"{self.base_url}/doctor/getPatientGlucose"

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(url, headers=headers, json=payload)
            response.raise_for_status()
            data = response.json()

            if data.get("status") == 200:
                return data.get("content", [])
            else:
                raise Exception(f"Glucose fetch failed: {data.get('statusMessage', 'Unknown error')}")

    async def get_patient_questionnaire(self, patient_id: int) -> Dict[str, Any]:
        """
        Fetch patient questionnaire responses from Revival365 API.

        Args:
            patient_id: The patient ID to fetch questionnaire for

        Returns:
            Dict containing questionnaire data organized by topics

        Raises:
            httpx.HTTPError: If the request fails
            Exception: If the API returns an error status
        """
        token = await self._get_access_token()

        headers = {"Authorization": f"Bearer {token}"}
        url = f"{self.base_url}/questions/patients/{patient_id}"

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
            data = response.json()

            if data.get("status") == 200:
                return data.get("content", {})
            elif data.get("status") == 9:
                # No content found
                return {}
            else:
                raise Exception(f"Questionnaire fetch failed: {data.get('statusMessage', 'Unknown error')}")

    async def fetch_xml_report(self, user_id: int) -> Optional[str]:
        """
        Fetch Thyrocare XML report from Revival365 API.

        Args:
            user_id: The user ID to fetch XML report for

        Returns:
            XML string if found, None otherwise

        Raises:
            httpx.HTTPError: If the request fails
            Exception: If the API returns an error status
        """
        token = await self._get_access_token()

        headers = {"Authorization": f"Bearer {token}"}
        url = f"{self.base_url}/medicalreport/getxmlreports/{user_id}"

        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
            data = response.json()

            if data.get("status") == 200:
                content = data.get("content")
                if isinstance(content, dict):
                    return content.get("xmlData") or content.get("xml")
                elif isinstance(content, str):
                    return content
                return None
            elif data.get("status") == 9:
                return None
            else:
                raise Exception(f"XML report fetch failed: {data.get('statusMessage', 'Unknown error')}")


# Singleton instance
_client: Optional[RevivalAPIClient] = None


def get_revival_client() -> RevivalAPIClient:
    """Get or create the singleton Revival API client instance."""
    global _client
    if _client is None:
        _client = RevivalAPIClient()
    return _client
