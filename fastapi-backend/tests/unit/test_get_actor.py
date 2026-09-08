from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from src.auth import create_token
from src.cognito_auth import Actor
from src.exceptions import AuthenticationError
from src.routes import deps


def _staff_header():
    token = create_token(staff_id=1, role="doctor")
    return f"Bearer {token}"


@pytest.mark.asyncio
async def test_staff_jwt_resolves_to_staff_actor():
    actor = await deps.get_actor(
        authorization=_staff_header(),
        user_repo=AsyncMock(),
        staff_repo=AsyncMock(),
        dashboard_service=AsyncMock(),
    )
    assert actor == Actor(kind="staff", id="1", role="doctor")


@pytest.mark.asyncio
async def test_missing_auth_header_rejected():
    with pytest.raises(AuthenticationError):
        await deps.get_actor(
            authorization=None,
            user_repo=AsyncMock(),
            staff_repo=AsyncMock(),
            dashboard_service=AsyncMock(),
        )


@pytest.mark.asyncio
async def test_existing_patient_cognito_token_skips_auto_assignment():
    user_repo = AsyncMock()
    user_repo.get_or_create_by_cognito = AsyncMock(return_value=(42, False))
    staff_repo = AsyncMock()
    dashboard_service = AsyncMock()

    with patch.object(
        deps, "verify_cognito_access_token", AsyncMock(return_value={"sub": "cognito-sub"})
    ), patch.object(deps, "get_cognito_phone_number", AsyncMock(return_value="+911234567890")):
        actor = await deps.get_actor(
            authorization="Bearer not-a-staff-jwt",
            user_repo=user_repo,
            staff_repo=staff_repo,
            dashboard_service=dashboard_service,
        )

    assert actor == Actor(kind="patient", id="42")
    staff_repo.get_top_priority_doctor_id.assert_not_called()
    dashboard_service.assign_doctor.assert_not_called()


@pytest.mark.asyncio
async def test_new_patient_auto_assigns_top_priority_doctor():
    user_repo = AsyncMock()
    user_repo.get_or_create_by_cognito = AsyncMock(return_value=(101, True))
    staff_repo = AsyncMock()
    staff_repo.get_top_priority_doctor_id = AsyncMock(return_value=7)
    dashboard_service = AsyncMock()

    with patch.object(
        deps, "verify_cognito_access_token", AsyncMock(return_value={"sub": "new-sub"})
    ), patch.object(deps, "get_cognito_phone_number", AsyncMock(return_value="+919999999999")):
        actor = await deps.get_actor(
            authorization="Bearer not-a-staff-jwt",
            user_repo=user_repo,
            staff_repo=staff_repo,
            dashboard_service=dashboard_service,
        )

    assert actor == Actor(kind="patient", id="101")
    dashboard_service.assign_doctor.assert_awaited_once_with(101, 7)


@pytest.mark.asyncio
async def test_new_patient_with_no_eligible_doctor_left_unassigned():
    user_repo = AsyncMock()
    user_repo.get_or_create_by_cognito = AsyncMock(return_value=(202, True))
    staff_repo = AsyncMock()
    staff_repo.get_top_priority_doctor_id = AsyncMock(return_value=None)
    dashboard_service = AsyncMock()

    with patch.object(
        deps, "verify_cognito_access_token", AsyncMock(return_value={"sub": "sub-2"})
    ), patch.object(deps, "get_cognito_phone_number", AsyncMock(return_value="+917777777777")):
        actor = await deps.get_actor(
            authorization="Bearer not-a-staff-jwt",
            user_repo=user_repo,
            staff_repo=staff_repo,
            dashboard_service=dashboard_service,
        )

    assert actor == Actor(kind="patient", id="202")
    dashboard_service.assign_doctor.assert_not_called()
