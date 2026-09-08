"""
Smoke Test: Start app and verify no import errors, all routers load.
Tests that the full FastAPI app starts successfully with appointments module.
"""
import sys
sys.path.insert(0, '..')

print("=" * 70)
print("  SMOKE TEST: FastAPI App Startup")
print("=" * 70)

# Test 1: Import main app
print("\n[Test 1] Loading main FastAPI app...")
try:
    from fastapi import FastAPI
    from src.appointments import (
        appointments_router,
        availability_router,
        calendars_router,
        upcoming_router
    )
    print("✓ All appointment routers imported successfully")
except Exception as e:
    print(f"✗ FAILED to import routers: {e}")
    sys.exit(1)

# Test 2: Create a test app and register all routers
print("\n[Test 2] Creating FastAPI app instance and registering routers...")
try:
    app = FastAPI(title="Appointments Test App")

    app.include_router(appointments_router)
    app.include_router(availability_router)
    app.include_router(calendars_router)
    app.include_router(upcoming_router)

    print("✓ All 4 routers registered successfully")
except Exception as e:
    print(f"✗ FAILED to register routers: {e}")
    sys.exit(1)

# Test 3: Verify routes are registered
print("\n[Test 3] Verifying registered routes...")
try:
    routes = [route for route in app.routes if hasattr(route, 'path')]
    appointment_routes = [r for r in routes if '/v1/appointments' in r.path]
    availability_routes = [r for r in routes if '/v1/availability' in r.path]
    calendar_routes = [r for r in routes if '/v1/calendars' in r.path]
    upcoming_routes = [r for r in routes if '/v1/upcoming' in r.path]

    print(f"✓ Appointments routes: {len(appointment_routes)}")
    print(f"✓ Availability routes: {len(availability_routes)}")
    print(f"✓ Calendars routes: {len(calendar_routes)}")
    print(f"✓ Upcoming routes: {len(upcoming_routes)}")
    print(f"✓ Total routes: {len(routes)}")

    assert len(routes) > 10, f"Expected 10+ routes, got {len(routes)}"
except Exception as e:
    print(f"✗ FAILED to verify routes: {e}")
    sys.exit(1)

# Test 4: Test route methods
print("\n[Test 4] Verifying route methods...")
try:
    methods_found = {}
    for route in routes:
        if hasattr(route, 'path') and hasattr(route, 'methods'):
            for method in route.methods:
                if method not in methods_found:
                    methods_found[method] = 0
                methods_found[method] += 1

    for method, count in sorted(methods_found.items()):
        print(f"  {method}: {count} endpoints")

    assert 'GET' in methods_found, "No GET endpoints found"
    assert 'POST' in methods_found, "No POST endpoints found"
    assert 'PUT' in methods_found, "No PUT endpoints found"
    assert 'DELETE' in methods_found, "No DELETE endpoints found"
    print("✓ All HTTP methods present")
except Exception as e:
    print(f"✗ FAILED method verification: {e}")
    sys.exit(1)

# Test 5: Verify dependencies work
print("\n[Test 5] Verifying core dependencies...")
try:
    from src.appointments.core.google_client import get_google_service
    from src.appointments.core.lock import get_redis, booking_lock
    from src.appointments.config import config
    from src.appointments.utils.time_utils import IST, parse_slot_time

    print("✓ google_client loads")
    print("✓ lock module loads")
    print("✓ config module loads")
    print("✓ time_utils loads")
except Exception as e:
    print(f"✗ FAILED dependency verification: {e}")
    sys.exit(1)

# Test 6: Verify schemas
print("\n[Test 6] Verifying schemas...")
try:
    from src.appointments.schemas.appointments import (
        BookAppointmentBody,
        AppointmentResponse,
        FreeSlotsResponse
    )
    from src.appointments.schemas.availability import AvailabilityResponse

    print("✓ All schemas load")
except Exception as e:
    print(f"✗ FAILED schema verification: {e}")
    sys.exit(1)

# Test 7: Verify services
print("\n[Test 7] Verifying services...")
try:
    from src.appointments.services import (
        appointment_service,
        availability_service,
        calendar_service,
        slot_service
    )

    print("✓ appointment_service loads")
    print("✓ availability_service loads")
    print("✓ calendar_service loads")
    print("✓ slot_service loads")
except Exception as e:
    print(f"✗ FAILED service verification: {e}")
    sys.exit(1)

# Test 8: Verify exception handling
print("\n[Test 8] Verifying exception handling...")
try:
    from src.exceptions import (
        SlotUnavailableError,
        PastDateError,
        NotFoundError,
        ValidationError,
        GoogleAPIError,
        LockAcquisitionError
    )

    assert SlotUnavailableError.status_code == 409
    assert NotFoundError.status_code == 404
    assert ValidationError.status_code == 400

    print("✓ All exceptions load with correct status codes")
except Exception as e:
    print(f"✗ FAILED exception verification: {e}")
    sys.exit(1)

# Test 9: List all endpoints
print("\n[Test 9] Complete endpoint listing...")
print("\n  Appointments Endpoints:")
for route in sorted(appointment_routes, key=lambda r: r.path):
    methods = ', '.join(sorted(route.methods - {'OPTIONS', 'HEAD'})) if hasattr(route, 'methods') else 'N/A'
    print(f"    {methods:20} {route.path}")

print("\n  Availability Endpoints:")
for route in sorted(availability_routes, key=lambda r: r.path):
    methods = ', '.join(sorted(route.methods - {'OPTIONS', 'HEAD'})) if hasattr(route, 'methods') else 'N/A'
    print(f"    {methods:20} {route.path}")

print("\n  Calendars Endpoints:")
for route in sorted(calendar_routes, key=lambda r: r.path):
    methods = ', '.join(sorted(route.methods - {'OPTIONS', 'HEAD'})) if hasattr(route, 'methods') else 'N/A'
    print(f"    {methods:20} {route.path}")

print("\n  Upcoming Endpoints:")
for route in sorted(upcoming_routes, key=lambda r: r.path):
    methods = ', '.join(sorted(route.methods - {'OPTIONS', 'HEAD'})) if hasattr(route, 'methods') else 'N/A'
    print(f"    {methods:20} {route.path}")

print("\n" + "=" * 70)
print("✓ SMOKE TEST PASSED: App starts successfully with all routers!")
print("=" * 70)
print("\nSummary:")
print(f"  • {len(routes)} total routes registered")
print(f"  • 4 routers loaded (appointments, availability, calendars, upcoming)")
print(f"  • All dependencies available")
print(f"  • All exceptions configured")
print(f"  • HTTP methods: GET, POST, PUT, DELETE")
print("\nReady for integration testing!")
