from __future__ import annotations

import logging
from typing import Optional

from fastapi import Depends, Header
from psycopg import AsyncConnection

from ..auth import decode_token
from ..cognito_auth import Actor, get_cognito_phone_number, verify_cognito_access_token
from ..db import get_db
from ..exceptions import AuthorizationError, AuthenticationError
from ..repositories import (
    BodyMetricsRepository,
    DashboardRepository,
    DeviceRepository,
    ExclusionCriteriaRepository,
    HealthRepository,
    LifestyleInfoRepository,
    NutritionRepository,
    PaymentRepository,
    ProtocolPatientRepository,
    QuestionnaireRepository,
    StaffRepository,
    UserRepository,
    ClinicalRepository,
    AuditLogRepository,
    AppSettingsRepository,
    GoogleCredentialsRepository,
)
from ..services.body_metrics_service import BodyMetricsService
from ..services.dashboard_service import DashboardService
from ..services.payment_order_service import PaymentOrderService
from ..services.patient_support_service import PatientSupportService
from ..auth import require_staff

logger = logging.getLogger(__name__)


def format_staff_actor(token_data: dict) -> str:
    staff_id = token_data.get("sub") or "unknown"
    role = token_data.get("role") or "unknown"
    return f"staff:{staff_id}:{role}"


def require_staff_actor(token_data: dict = Depends(require_staff)) -> str:
    return format_staff_actor(token_data)


def require_program_admin(token_data: dict = Depends(require_staff)) -> dict:
    if token_data.get("role") != "program_admin":
        raise AuthorizationError("This action requires program admin privileges")
    return token_data


def require_technical_admin(token_data: dict = Depends(require_staff)) -> dict:
    if token_data.get("role") != "technical_admin":
        raise AuthorizationError("This action requires technical admin privileges")
    return token_data


def get_staff_repo(conn: AsyncConnection = Depends(get_db)) -> StaffRepository:
    return StaffRepository(conn)


def get_app_settings_repo(conn: AsyncConnection = Depends(get_db)) -> AppSettingsRepository:
    return AppSettingsRepository(conn)


def get_google_credentials_repo(conn: AsyncConnection = Depends(get_db)) -> GoogleCredentialsRepository:
    return GoogleCredentialsRepository(conn)


def get_payment_repo(conn: AsyncConnection = Depends(get_db)) -> PaymentRepository:
    return PaymentRepository(conn)


def get_payment_order_service(
    repo: PaymentRepository = Depends(get_payment_repo),
) -> PaymentOrderService:
    return PaymentOrderService(repo, repo.conn)


def get_user_repo(conn: AsyncConnection = Depends(get_db)) -> UserRepository:
    return UserRepository(conn)


def get_device_repo(conn: AsyncConnection = Depends(get_db)) -> DeviceRepository:
    return DeviceRepository(conn)


def get_patient_support_service(
    payment_repo: PaymentRepository = Depends(get_payment_repo),
    device_repo: DeviceRepository = Depends(get_device_repo),
) -> PatientSupportService:
    return PatientSupportService(payment_repo, device_repo, payment_repo.conn)


def get_nutrition_repo(conn: AsyncConnection = Depends(get_db)) -> NutritionRepository:
    return NutritionRepository(conn)


def get_health_repo(conn: AsyncConnection = Depends(get_db)) -> HealthRepository:
    return HealthRepository(conn)


def get_dashboard_repo(conn: AsyncConnection = Depends(get_db)) -> DashboardRepository:
    return DashboardRepository(conn)


def get_dashboard_service(
    repo: DashboardRepository = Depends(get_dashboard_repo),
) -> DashboardService:
    return DashboardService(repo, repo.conn)


def get_body_metrics_repo(conn: AsyncConnection = Depends(get_db)) -> BodyMetricsRepository:
    return BodyMetricsRepository(conn)


def get_body_metrics_service(
    repo: BodyMetricsRepository = Depends(get_body_metrics_repo),
) -> BodyMetricsService:
    return BodyMetricsService(repo)


def get_lifestyle_repo(conn: AsyncConnection = Depends(get_db)) -> LifestyleInfoRepository:
    return LifestyleInfoRepository(conn)


def get_questionnaire_repo(conn: AsyncConnection = Depends(get_db)) -> QuestionnaireRepository:
    return QuestionnaireRepository(conn)


def get_exclusion_criteria_repo(conn: AsyncConnection = Depends(get_db)) -> ExclusionCriteriaRepository:
    return ExclusionCriteriaRepository(conn)


def get_protocol_repo(conn: AsyncConnection = Depends(get_db)) -> ProtocolPatientRepository:
    return ProtocolPatientRepository(conn)


def get_clinical_repo(conn: AsyncConnection = Depends(get_db)) -> ClinicalRepository:
    return ClinicalRepository(conn)


def get_audit_log_repo() -> AuditLogRepository:
    return AuditLogRepository()


async def get_actor(
    authorization: Optional[str] = Header(None),
    user_repo: UserRepository = Depends(get_user_repo),
    staff_repo: StaffRepository = Depends(get_staff_repo),
    dashboard_service: DashboardService = Depends(get_dashboard_service),
) -> Actor:
    """
    Resolves the caller's identity from either a staff JWT or a verified Cognito
    patient access token — the single dependency replacing require_user and
    require_self_or_staff. Route handlers keep their own ownership-check shape
    (path/query/body compare, or a DB lookup) but compare against actor.id instead
    of a raw trusted header.

    For a patient token, this doubles as signup: a phone number with no matching
    patient_auth row gets a new users row created on the spot (see
    UserRepository.get_or_create_by_cognito), since there is no external system
    left to have created the patient record ahead of time. A newly created patient
    is auto-assigned the highest-priority active doctor, if one is configured.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise AuthenticationError("missing_auth_header")
    token = authorization.removeprefix("Bearer ")

    try:
        token_data = decode_token(token)
        return Actor(kind="staff", id=str(token_data.get("sub")), role=token_data.get("role"))
    except AuthenticationError:
        pass

    claims = await verify_cognito_access_token(token)
    phone = await get_cognito_phone_number(token)
    user_id, is_new = await user_repo.get_or_create_by_cognito(
        cognito_sub=claims["sub"], phone=phone
    )

    if is_new:
        doctor_id = await staff_repo.get_top_priority_doctor_id()
        if doctor_id is not None:
            await dashboard_service.assign_doctor(user_id, doctor_id)
        else:
            logger.warning(
                "New patient %s signed up with no doctor eligible for auto-assignment "
                "(no staff.assignment_priority set) — left unassigned", user_id
            )

    return Actor(kind="patient", id=str(user_id))


async def require_patient_access(
    user_id: int,
    actor: Actor = Depends(get_actor),
    dashboard_repo: DashboardRepository = Depends(get_dashboard_repo),
) -> Actor:
    """
    Authorizes access to one patient's (user_id's) data: the patient themself, their
    assigned doctor/dha_admin, or a program_admin/technical_admin (operational override).
    Other staff roles (e.g. health_coach, or an unassigned doctor/dha_admin) are denied —
    there is no "any staff can see any patient" fallback.
    """
    if actor.kind == "patient":
        if actor.id != str(user_id):
            raise AuthorizationError("Cannot access another user's data")
        return actor

    if actor.role in ("program_admin", "technical_admin"):
        return actor

    assignment = await dashboard_repo.get_assignment(user_id)
    if assignment:
        if actor.role == "doctor" and str(assignment["assigned_doctor_id"]) == actor.id:
            return actor
        if actor.role == "dha_admin" and str(assignment["assigned_dha_id"]) == actor.id:
            return actor

    raise AuthorizationError("Not authorized to access this patient's data")


async def require_patient_actor(actor: Actor = Depends(get_actor)) -> Actor:
    """
    Restricts a route to the caller's own patient account (staff tokens rejected).
    Shared replacement for the repeated inline `if actor.kind != "patient": raise ...`
    checks previously duplicated across route files.
    """
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    return actor
