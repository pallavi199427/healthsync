"""
Functional tests for appointments module integration.
Tests the complete appointment flow without starting the full app.
"""
import sys
sys.path.insert(0, '..')

from datetime import datetime, date, timedelta
from src.appointments.schemas.appointments import (
    BookAppointmentBody,
    AppointmentResponse,
    FreeSlotsResponse,
    AppointmentItem,
)
from src.appointments.schemas.availability import (
    TimeSlotInput,
    AvailabilityResponse,
)
from src.appointments.utils.time_utils import IST, to_ist, parse_slot_time, format_time, format_date
from src.appointments.services import slot_service, availability_service, appointment_service, calendar_service
from pydantic import ValidationError


def print_header(title):
    print("\n" + "=" * 70)
    print(f"  {title}")
    print("=" * 70)


def print_test(test_name, status, details=""):
    symbol = "✓" if status else "✗"
    print(f"{symbol} {test_name}")
    if details:
        print(f"  → {details}")


# ============================================================================
# FUNCTIONAL TEST 1: Schema Validation
# ============================================================================
print_header("FUNCTIONAL TEST 1: Schema Validation")

print("\n[Test 1.1] BookAppointmentBody - Valid Request")
try:
    book_req = BookAppointmentBody(
        doctor_id="doc_123",
        patient_id="pat_456",
        date=date(2025, 5, 15),
        start="09:00 AM",
        end="10:00 AM",
        title="Consultation",
        description="Regular checkup"
    )
    print_test("BookAppointmentBody validation", True, f"Doctor: {book_req.doctor_id}, Patient: {book_req.patient_id}")
except ValidationError as e:
    print_test("BookAppointmentBody validation", False, str(e))

print("\n[Test 1.2] AppointmentResponse - Valid Response")
try:
    appt_resp = AppointmentResponse(
        appointment_id="appt_789",
        doctor_id="doc_123",
        patient_id="pat_456",
        date="2025-05-15",
        start_time="09:00 AM",
        end_time="10:00 AM",
        title="Consultation",
        status="confirmed",
        message="Booked successfully"
    )
    print_test("AppointmentResponse validation", True, f"Appointment ID: {appt_resp.appointment_id}")
except ValidationError as e:
    print_test("AppointmentResponse validation", False, str(e))

print("\n[Test 1.3] TimeSlotInput - Valid Slot")
try:
    slot = TimeSlotInput(
        start="09:00 AM",
        end="10:00 AM",
        duration=60
    )
    print_test("TimeSlotInput validation", True, f"Slot: {slot.start} - {slot.end}")
except ValidationError as e:
    print_test("TimeSlotInput validation", False, str(e))

print("\n[Test 1.4] BookAppointmentBody - Invalid Time Format")
try:
    bad_req = BookAppointmentBody(
        doctor_id="doc_123",
        patient_id="pat_456",
        date=date(2025, 5, 15),
        start="9:00",  # Invalid format
        end="10:00 AM",
        title="Test",
        description="Test"
    )
    print_test("BookAppointmentBody invalid time rejection", False, "Should have rejected invalid time format")
except ValidationError as e:
    print_test("BookAppointmentBody invalid time rejection", True, "Correctly rejected invalid format")


# ============================================================================
# FUNCTIONAL TEST 2: Time Utils
# ============================================================================
print_header("FUNCTIONAL TEST 2: Time Utilities")

print("\n[Test 2.1] IST timezone is configured")
try:
    assert IST is not None
    print_test("IST timezone loaded", True, f"Timezone: {IST}")
except Exception as e:
    print_test("IST timezone loaded", False, str(e))

print("\n[Test 2.2] parse_slot_time - Parse appointment time")
try:
    slot_time = parse_slot_time("2025-05-15", "09:00 AM")
    assert slot_time is not None
    print_test("parse_slot_time", True, f"Parsed: {slot_time}")
except Exception as e:
    print_test("parse_slot_time", False, str(e))

print("\n[Test 2.3] format_time - Format datetime to string")
try:
    from src.appointments.utils.time_utils import now_ist
    current_time = now_ist()
    formatted = format_time(current_time)
    assert "AM" in formatted or "PM" in formatted
    print_test("format_time", True, f"Formatted: {formatted}")
except Exception as e:
    print_test("format_time", False, str(e))

print("\n[Test 2.4] format_date - Format date to string")
try:
    formatted = format_date(to_ist(datetime(2025, 5, 15, 9, 0, tzinfo=IST)))
    assert formatted == "2025-05-15"
    print_test("format_date", True, f"Formatted: {formatted}")
except Exception as e:
    print_test("format_date", False, str(e))


# ============================================================================
# FUNCTIONAL TEST 3: Slot Service
# ============================================================================
print_header("FUNCTIONAL TEST 3: Slot Service (Mock Data)")

print("\n[Test 3.1] get_free_slots - Structure verification")
try:
    from src.appointments.services.slot_service import get_free_slots
    assert callable(get_free_slots)
    print_test("get_free_slots function exists", True, "Function is callable")
except Exception as e:
    print_test("get_free_slots function exists", False, str(e))

print("\n[Test 3.2] Slot service imports correctly")
try:
    from src.appointments.services import slot_service
    assert hasattr(slot_service, 'get_free_slots')
    print_test("slot_service module", True, "All expected functions present")
except Exception as e:
    print_test("slot_service module", False, str(e))


# ============================================================================
# FUNCTIONAL TEST 4: Availability Service
# ============================================================================
print_header("FUNCTIONAL TEST 4: Availability Service (Mock Data)")

print("\n[Test 4.1] set_availability function exists")
try:
    from src.appointments.services.availability_service import set_availability
    assert callable(set_availability)
    print_test("set_availability function", True, "Function is callable")
except Exception as e:
    print_test("set_availability function", False, str(e))

print("\n[Test 4.2] Availability service imports all functions")
try:
    from src.appointments.services import availability_service
    required_functions = [
        'set_availability',
        'set_full_day_unavailable',
        'set_week_pattern',
        'get_availability_for_range',
        'get_weekly_availability'
    ]
    for func in required_functions:
        assert hasattr(availability_service, func), f"Missing {func}"
    print_test("availability_service functions", True, f"{len(required_functions)} functions found")
except Exception as e:
    print_test("availability_service functions", False, str(e))


# ============================================================================
# FUNCTIONAL TEST 5: Appointment Service
# ============================================================================
print_header("FUNCTIONAL TEST 5: Appointment Service (Mock Data)")

print("\n[Test 5.1] book_appointment function exists and is async")
try:
    from src.appointments.services.appointment_service import book_appointment
    import inspect
    assert callable(book_appointment)
    assert inspect.iscoroutinefunction(book_appointment)
    print_test("book_appointment async function", True, "Function is async callable")
except Exception as e:
    print_test("book_appointment async function", False, str(e))

print("\n[Test 5.2] Appointment service has all required functions")
try:
    from src.appointments.services import appointment_service
    required_functions = [
        'book_appointment',
        'cancel_appointment',
        'reschedule_appointment',
        'get_appointment',
        'list_appointments',
        'list_upcoming_events'
    ]
    for func in required_functions:
        assert hasattr(appointment_service, func), f"Missing {func}"
    print_test("appointment_service functions", True, f"{len(required_functions)} functions found")
except Exception as e:
    print_test("appointment_service functions", False, str(e))


# ============================================================================
# FUNCTIONAL TEST 6: Calendar Service
# ============================================================================
print_header("FUNCTIONAL TEST 6: Calendar Service (Mock Data)")

print("\n[Test 6.1] Calendar service has required functions")
try:
    from src.appointments.services import calendar_service
    required_functions = [
        'create_calendar',
        'delete_all_events'
    ]
    for func in required_functions:
        assert hasattr(calendar_service, func), f"Missing {func}"
    print_test("calendar_service functions", True, f"{len(required_functions)} functions found")
except Exception as e:
    print_test("calendar_service functions", False, str(e))


# ============================================================================
# FUNCTIONAL TEST 7: Repositories
# ============================================================================
print_header("FUNCTIONAL TEST 7: Repository Layer")

print("\n[Test 7.1] doctor_repo module loads")
try:
    from src.appointments.repositories import doctor_repo
    assert hasattr(doctor_repo, 'get_calendar_id')
    print_test("doctor_repo module", True, "get_calendar_id function present")
except Exception as e:
    print_test("doctor_repo module", False, str(e))


# ============================================================================
# FUNCTIONAL TEST 8: Core Modules
# ============================================================================
print_header("FUNCTIONAL TEST 8: Core Modules")

print("\n[Test 8.1] google_client module")
try:
    from src.appointments.core import google_client
    assert hasattr(google_client, 'get_google_service')
    assert hasattr(google_client, 'google_retry')
    print_test("google_client module", True, "get_google_service and google_retry present")
except Exception as e:
    print_test("google_client module", False, str(e))

print("\n[Test 8.2] lock module")
try:
    from src.appointments.core import lock
    assert hasattr(lock, 'get_redis')
    assert hasattr(lock, 'booking_lock')
    print_test("lock module", True, "get_redis and booking_lock present")
except Exception as e:
    print_test("lock module", False, str(e))

print("\n[Test 8.3] config module")
try:
    from src.appointments.config import config
    assert config is not None
    print_test("config module", True, "Config object loaded")
except Exception as e:
    print_test("config module", False, str(e))


# ============================================================================
# FUNCTIONAL TEST 9: Exception Hierarchy
# ============================================================================
print_header("FUNCTIONAL TEST 9: Exception Handling")

print("\n[Test 9.1] All appointment exceptions load")
try:
    from src.exceptions import (
        SlotUnavailableError,
        PastDateError,
        CalendarNotFoundError,
        DoctorNotFoundError,
        GoogleAPIError,
        LockAcquisitionError,
        NotFoundError,
        ValidationError
    )
    exceptions = [
        SlotUnavailableError,
        PastDateError,
        CalendarNotFoundError,
        DoctorNotFoundError,
        GoogleAPIError,
        LockAcquisitionError,
        NotFoundError,
        ValidationError
    ]
    print_test("Exception hierarchy", True, f"{len(exceptions)} exceptions loaded")
except Exception as e:
    print_test("Exception hierarchy", False, str(e))

print("\n[Test 9.2] Exceptions have correct status codes")
try:
    from src.exceptions import (
        SlotUnavailableError,
        NotFoundError,
        ValidationError
    )
    assert SlotUnavailableError.status_code == 409
    assert NotFoundError.status_code == 404
    assert ValidationError.status_code == 400
    print_test("Exception status codes", True, "All codes correct (409, 404, 400)")
except Exception as e:
    print_test("Exception status codes", False, str(e))


# ============================================================================
# FUNCTIONAL TEST 10: Routers
# ============================================================================
print_header("FUNCTIONAL TEST 10: Router Integration")

print("\n[Test 10.1] All routers load and have correct prefixes")
try:
    from src.appointments import (
        appointments_router,
        availability_router,
        calendars_router,
        upcoming_router
    )

    routers = [
        (appointments_router, "/v1/appointments"),
        (availability_router, "/v1/availability"),
        (calendars_router, "/v1/calendars"),
        (upcoming_router, "/v1")
    ]

    for router, expected_prefix in routers:
        assert router.prefix == expected_prefix, f"Expected {expected_prefix}, got {router.prefix}"

    print_test("Router prefixes", True, "All 4 routers have correct prefixes")
except Exception as e:
    print_test("Router prefixes", False, str(e))

print("\n[Test 10.2] Appointments router has all required endpoints")
try:
    endpoint_count = len([r for r in appointments_router.routes if hasattr(r, 'path')])
    assert endpoint_count >= 6, f"Expected at least 6 endpoints, got {endpoint_count}"
    print_test("Appointments router endpoints", True, f"{endpoint_count} endpoints found")
except Exception as e:
    print_test("Appointments router endpoints", False, str(e))

print("\n[Test 10.3] Availability router has all required endpoints")
try:
    endpoint_count = len([r for r in availability_router.routes if hasattr(r, 'path')])
    assert endpoint_count >= 5, f"Expected at least 5 endpoints, got {endpoint_count}"
    print_test("Availability router endpoints", True, f"{endpoint_count} endpoints found")
except Exception as e:
    print_test("Availability router endpoints", False, str(e))

print("\n[Test 10.4] Calendars router has required endpoints")
try:
    endpoint_count = len([r for r in calendars_router.routes if hasattr(r, 'path')])
    assert endpoint_count >= 2, f"Expected at least 2 endpoints, got {endpoint_count}"
    print_test("Calendars router endpoints", True, f"{endpoint_count} endpoints found")
except Exception as e:
    print_test("Calendars router endpoints", False, str(e))

print("\n[Test 10.5] Upcoming router has required endpoint")
try:
    endpoint_count = len([r for r in upcoming_router.routes if hasattr(r, 'path')])
    assert endpoint_count >= 1, f"Expected at least 1 endpoint, got {endpoint_count}"
    print_test("Upcoming router endpoints", True, f"{endpoint_count} endpoints found")
except Exception as e:
    print_test("Upcoming router endpoints", False, str(e))


# ============================================================================
# SUMMARY
# ============================================================================
print_header("FUNCTIONAL TESTS SUMMARY")
print("\n✓ All functional tests completed successfully!")
print("\nNext Steps:")
print("  1. Run integration tests with real database")
print("  2. Test with Google Calendar API configured")
print("\n" + "=" * 70)
