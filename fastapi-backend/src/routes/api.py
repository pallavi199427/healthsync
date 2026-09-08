from fastapi import APIRouter

from .health_ingest import router as health_ingest_router
from .health_readings import router as health_readings_router
from .health_reports import router as health_reports_router
from .nutrition import router as nutrition_router
from .devices import router as devices_router
from .users import router as users_router
from .s3 import router as s3_router
from .config import router as config_router
from .questionnaire import router as questionnaire_router
from .body_metrics import router as body_metrics_router
from .lifestyle_info import router as lifestyle_info_router
from .patient_dashboard import router as patient_dashboard_router
from .protocol import router as protocol_router
from .payments import router as payments_router
from .payment_orders import router as payment_orders_router
from .lifecycle import router as lifecycle_router
from .staff_auth import router as staff_auth_router
from .staff_admin import router as staff_admin_router
from .settings_admin import router as settings_admin_router
from .google_credentials_admin import router as google_credentials_admin_router
from .system_status_admin import router as system_status_admin_router
from .audit_log_admin import router as audit_log_admin_router
from .patient_support import router as patient_support_router, queue_router as support_queue_router
from .bootstrap import router as bootstrap_router
from .data_export import router as data_export_router
from .data_erasure import router as data_erasure_router
from .journey import router as journey_router
from .exclusion_criteria import router as exclusion_criteria_router
from .phases import router as phases_router
from .system import router as system_router
from .voicegluco import router as voicegluco_router
from .clinical import router as clinical_router
from .calls import router as calls_router

from ..appointments import (
    appointments_router,
    availability_router,
    calendars_router,
    upcoming_router,
)

api_router = APIRouter()

api_router.include_router(health_ingest_router)
api_router.include_router(health_readings_router)
api_router.include_router(health_reports_router)
api_router.include_router(nutrition_router)
api_router.include_router(devices_router)
api_router.include_router(users_router)
api_router.include_router(s3_router)
api_router.include_router(config_router)
api_router.include_router(questionnaire_router)
api_router.include_router(body_metrics_router)
api_router.include_router(lifestyle_info_router)
api_router.include_router(patient_dashboard_router)
api_router.include_router(protocol_router)
api_router.include_router(payments_router)
api_router.include_router(payment_orders_router)
api_router.include_router(lifecycle_router)
api_router.include_router(staff_auth_router)
api_router.include_router(staff_admin_router)
api_router.include_router(settings_admin_router)
api_router.include_router(google_credentials_admin_router)
api_router.include_router(system_status_admin_router)
api_router.include_router(audit_log_admin_router)
api_router.include_router(patient_support_router)
api_router.include_router(support_queue_router)
api_router.include_router(bootstrap_router)
api_router.include_router(data_export_router)
api_router.include_router(data_erasure_router)
api_router.include_router(journey_router)
api_router.include_router(exclusion_criteria_router)
api_router.include_router(phases_router)
api_router.include_router(system_router)
api_router.include_router(voicegluco_router)
api_router.include_router(clinical_router)
api_router.include_router(calls_router)
api_router.include_router(appointments_router)
api_router.include_router(availability_router)
api_router.include_router(calendars_router)
api_router.include_router(upcoming_router)
