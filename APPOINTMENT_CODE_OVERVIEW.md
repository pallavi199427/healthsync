# Appointment System Code Overview

## Project Description
This is a **Google Calendar-based Doctor Appointment Booking System** built as an AWS Lambda application. It allows patients to view free slots, book appointments with doctors, and manage their calendars—all integrated with Google Calendar.

---

## Architecture Overview

```
AWS Lambda (lambda_function.py)
    ↓
Routes HTTP requests to appropriate API handlers
    ↓
Google Calendar API (via config.py credentials)
    ↓
Calendar management, slot availability, event creation
```

### Technology Stack
- **Runtime**: Python (AWS Lambda)
- **Calendar Backend**: Google Calendar API v3
- **Authentication**: Google Service Account (serviceaccount.json)
- **Time Zone**: Asia/Kolkata (IST - Indian Standard Time)
- **HTTP Interface**: REST API endpoints

---

## Core Components

### 1. **config.py** - Authentication Setup
```python
- Loads service account credentials from serviceaccount.json
- Initializes Google Calendar API v3 client
- Scope: https://www.googleapis.com/auth/calendar (full calendar access)
```
**Purpose**: Centralized configuration for Google API authentication

---

### 2. **lambda_function.py** - Main API Router
The entry point for all HTTP requests. Routes requests based on URL paths:

#### API Endpoints:

| Path | Method | Purpose |
|------|--------|---------|
| `/appointment` | GET | List events by date for a doctor's calendar |
| `/calendar` | POST | Create a new calendar for a doctor |
| `/slots/available` | GET | Get free appointment slots |
| `/create_appointment` | POST | Book a new appointment |
| `/delete_appointment` | POST | Cancel an appointment |
| `/patient_appointment` | GET | List appointments for a specific patient |
| `/upcoming_events` | GET | Get scheduled events for the next period |
| `/set_availability` | POST | Set doctor's availability |

#### Key Functions:
- `create_response()` - Standardizes API responses with proper HTTP headers and CORS
- `handle_error()` - Centralized error handling
- `api_*()` functions - Handle each endpoint's business logic

---

### 3. **create_calendar.py** - Calendar Creation
```python
create_calendar_with_id(id)
├─ Creates a new Google Calendar for a doctor
├─ Sets timezone to IST (Asia/Kolkata)
└─ Returns the generated calendar_id
```
**Use Case**: When a new doctor joins, a dedicated calendar is created for them.

---

### 4. **create_slots_patient.py** - Appointment Booking
```python
create_event_from_slot(
    calendar_id,
    selected_slot_start,
    selected_slot_end,
    title,
    description,
    selected_date,
    patient_id
)
```

**Key Features**:
- Validates all required parameters
- Converts times to IST
- Prevents booking in the past
- Checks for overlapping appointments (prevents double-booking)
- Stores patient_id in extended properties for tracking
- Returns confirmation with appointment ID and time

**Flow**:
1. Parse time strings (e.g., "02:00 PM" + date)
2. Check if time is in the future
3. Query Google Calendar for existing events in that slot
4. If no conflicts, create the event
5. Return appointment confirmation

---

### 5. **free_slots_patient.py** - Availability Search
```python
get_available_slots(calendar_id, date, duration)
```

**How It Works**:
1. Uses Google Calendar's `freebusy` API to query busy slots
2. Checks 7-day period from today (or specified date)
3. Works hours: 9:00 AM - 6:00 PM IST
4. Returns slots grouped by date with start/end times

**Example Output**:
```json
{
  "free_slots": [
    {
      "date": "2025-03-20",
      "slots": [
        {"start": "09:00 AM", "end": "10:00 AM"},
        {"start": "11:00 AM", "end": "12:00 PM"}
      ]
    }
  ]
}
```

---

### 6. **list_patient_events.py** - Patient History
Retrieves all appointments for a specific patient (by patient_id)

**Filter Options**:
- By date (optional)
- By patient_id (required)
- By calendar_id (optional)

---

### 7. **doctor_list_events.py** - Doctor's Schedule
Lists all events on a doctor's calendar for a specific date

---

### 8. **delete_event.py** - Cancellation
Removes an event from the calendar by event_id

---

### 9. **set_schedule.py** - Availability Configuration
```python
set_availability(calendar_id, date, available_slots)
set_full_day_unavailability(calendar_id, date)
```
Allows doctors to mark specific hours as available or mark entire days as unavailable.

---

### 10. **schedular_function.py** - Event Scheduling
Lists upcoming events within a specified time window (hours + minutes from now)

---

## Data Flow Examples

### **Scenario 1: Patient Books an Appointment**
```
1. Frontend calls /slots/available?calendar_id=doctor123
2. System queries Google Calendar for free hours
3. Returns available 1-hour slots for next 7 days
4. Patient selects a slot and calls /create_appointment
5. System verifies the slot is still free
6. Creates event in Google Calendar with patient_id metadata
7. Returns appointment confirmation with ID
```

### **Scenario 2: Doctor Sets Availability**
```
1. Doctor provides availability data:
   {
     "calendar_id": "doctor@example.com",
     "availability": [
       {"date": "2025-03-20", "available_slots": ["09:00-12:00", "14:00-18:00"]},
       {"date": "2025-03-21", "available_slots": []}  // Mark unavailable
     ]
   }
2. System creates blocking events or sets busy times
3. Affects future free_slots queries
```

---

## Important Design Patterns

### 1. **Timezone Handling**
- All times stored in UTC internally
- Converted to IST for display/input
- Uses `dateutil.tz.gettz('Asia/Kolkata')`

### 2. **Conflict Prevention**
- Before creating appointment, queries calendar for overlaps
- Skips "transparent" events (won't block slots)
- Prevents past date bookings

### 3. **Patient Tracking**
- Each appointment stores `patient_id` in extended properties
- Allows querying appointments by patient without separate database

### 4. **CORS Headers**
- All responses include `Access-Control-Allow-Origin: '*'`
- Allows frontend calls from any domain

### 5. **Error Handling**
- Centralized with `handle_error()` function
- All errors return proper HTTP status codes
- Logging for debugging

---

## API Request/Response Examples

### Get Available Slots
**Request**:
```
GET /slots/available?calendar_id=doc123&date=2025-03-20&duration=60
```

**Response** (200):
```json
{
  "free_slots": [
    {
      "date": "2025-03-20",
      "slots": [
        {"start": "09:00 AM", "end": "10:00 AM"},
        {"start": "10:00 AM", "end": "11:00 AM"}
      ]
    }
  ]
}
```

---

### Create Appointment
**Request**:
```
POST /create_appointment?calendar_id=doc123
{
  "start": "02:00 PM",
  "end": "03:00 PM",
  "date": "2025-03-20",
  "title": "Consultation",
  "description": "Regular checkup",
  "patient_id": "patient_456"
}
```

**Response** (201):
```json
{
  "appointmentId": "abc123def456",
  "start_time": "02:00 PM",
  "end_time": "03:00 PM",
  "status": "confirmed",
  "message": "Your appointment has been successfully booked."
}
```

---

### Delete Appointment
**Request**:
```
POST /delete_appointment
{
  "calendar_id": "doc123",
  "event_id": "abc123def456"
}
```

**Response** (200):
```json
{
  "status": "success",
  "message": "Event deleted successfully"
}
```

---

## Directory Structure (Two Versions)

Both versions contain similar modules with slight differences:

```
appointment/
├── appointment1/          (Latest version with all features)
│   ├── lambda_function.py
│   ├── config.py
│   ├── create_calendar.py
│   ├── create_slots_patient.py
│   ├── free_slots_patient.py
│   ├── list_patient_events.py
│   ├── doctor_list_events.py
│   ├── delete_event.py
│   ├── set_schedule.py
│   ├── schedular_function.py
│   ├── serviceaccount.json
│   └── calender_utils/
│
└── appointment2/          (API version with additional features)
    ├── lambda_function.py
    ├── date_pattern.py    (NEW)
    ├── edit_schedule.py   (NEW)
    ├── empty_calender.py  (NEW)
    ├── week_pattern.py    (NEW)
    ├── Year_schedule.py   (NEW)
    ├── (other shared modules)
    └── serviceaccount.1.json
```

**Version 2 Differences**:
- `date_pattern.py`: Handle repeating appointments on specific dates
- `week_pattern.py`: Handle weekly recurring patterns (e.g., Monday-Friday)
- `Year_schedule.py`: Set availability for entire years
- `edit_schedule.py`: Modify existing availability
- `empty_calender.py`: Clear calendar events

---

## Security Notes

⚠️ **Important**:
- `serviceaccount.json` contains private keys - must NOT be in version control
- CORS allows all origins (`Access-Control-Allow-Origin: '*'`) - consider restricting in production
- Patient data stored in Google Calendar extended properties (not encrypted)

---

## Deployment

This is an AWS Lambda application:
1. Package Python files + dependencies
2. Upload to AWS Lambda
3. Configure API Gateway routes to trigger lambda_handler()
4. Ensure Lambda has internet access for Google API calls
5. Set environment variables for serviceaccount.json path if needed

---

## Summary

This is a **production-ready appointment booking system** that:
- ✅ Integrates fully with Google Calendar
- ✅ Prevents double-booking with overlap detection
- ✅ Supports patient tracking via extended properties
- ✅ Handles timezone conversions automatically (IST)
- ✅ Provides REST API for frontend integration
- ✅ Includes error handling and logging
- ✅ Offers flexible scheduling and availability management
