# HealthSync API Documentation

**Version**: 1.0  
**Last Updated**: April 22, 2026  
**System**: Complete HealthSync Platform (FastAPI Backend + React Frontend)

---

## Table of Contents
1. [Backend APIs (FastAPI)](#backend-apis)
2. [Frontend Service APIs](#frontend-service-apis)
3. [External APIs](#external-apis)
4. [Authentication & Authorization](#authentication--authorization)
5. [API Configuration](#api-configuration)

---

## Backend APIs

### Overview
The FastAPI backend runs on **Port 8000** and provides comprehensive REST APIs for patient health management, protocols, medications, devices, and more.

---

## 1. User Management APIs

### Base Path: `/v1/users`

| Method | Endpoint | Purpose | Request Body |
|--------|----------|---------|--------------|
| POST | `/v1/users` | Create new user | User registration data |
| POST | `/v1/users/profile` | Update user profile | Profile information |
| PATCH | `/v1/users/call-token` | Update call token | Token data |
| GET | `/v1/users/fetchtrackedusers` | Get tracked users | - |
| PATCH | `/v1/users/{user_id}/targets` | Update user targets | Target configuration |
| GET | `/v1/users/{user_id}/targets` | Get user targets | - |

**Responses**:
- `TrackedUsersResponse` - List of tracked users
- User profile data with targets

---

## 2. Health Metrics APIs

### Base Path: `/v1/health`

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/v1/health/samples/upload` | Upload health samples |
| GET | `/v1/health/metrics/daily` | Get daily metrics |
| POST | `/v1/health/metrics/daily` | Create/update daily metrics |
| POST | `/v1/health/compute` | Compute health metrics |
| GET | `/v1/health/users/{user_id}/glucose` | Get glucose data |
| GET | `/v1/health/users/{user_id}/agp` | Get AGP (Ambulatory Glucose Profile) |
| GET | `/v1/health/users/{user_id}/glucose-metrics` | Get glucose metrics |
| GET | `/v1/health/users/{user_id}/heart-rate` | Get heart rate data |
| GET | `/v1/health/users/{user_id}/hrv` | Get HRV (Heart Rate Variability) |
| GET | `/v1/health/users/{user_id}/spo2` | Get SpO2 data |
| GET | `/v1/health/users/{user_id}/respiratory-rate` | Get respiratory rate |
| GET | `/v1/health/users/{user_id}/blood-pressure` | Get blood pressure data |
| GET | `/v1/health/users/{user_id}/steps` | Get step count |
| GET | `/v1/health/users/{user_id}/energy` | Get energy/calories |
| GET | `/v1/health/users/{user_id}/distance` | Get distance traveled |
| GET | `/v1/health/users/{user_id}/sleep` | Get sleep data |
| GET | `/v1/health/users/{user_id}/temperature` | Get temperature data |
| GET | `/v1/health/users/{user_id}/progress` | Get progress data |
| POST | `/v1/health/report/{user_id}/xml` | Generate XML report |

**Batch Endpoints**:
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/v1/health/users/batch/glucose` | Get batch glucose data for multiple users |

---

## 3. Body Metrics APIs

### Base Path: `/v1/body-metrics` (or `/body-metrics/{user_id}`)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/{user_id}` | Create body metric |
| GET | `/{user_id}` | Get all body metrics |
| GET | `/{user_id}/latest` | Get latest body metric |
| PUT | `/{user_id}/{metric_id}` | Update body metric |
| DELETE | `/{user_id}/{metric_id}` | Delete body metric |

**Response**: `BodyMetricResponse`

---

## 4. Device Management APIs

### Base Path: `/v1/devices`

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/v1/devices` | Register new device |
| POST | `/v1/devices/fitness_bands/{bandSerial}/battery` | Update device battery |
| GET | `/v1/devices/history` | Get device history |

**Devices Supported**:
- Fitness bands
- CGM (Continuous Glucose Monitors)
- Wearables

---

## 5. Nutrition APIs

### Base Path: `/v1/nutrition`

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/v1/nutrition/meals` | Create meal entry |
| POST | `/v1/nutrition/meals/{mealId}/nutrients` | Add nutrients to meal |
| POST | `/v1/nutrition/meals/upload` | Upload meal image/data |
| GET | `/v1/nutrition/meals` | Get meals |
| GET | `/v1/nutrition/users/{user_id}/food-iq` | Get food intelligence for user |

---

## 6. Questionnaire & Medication APIs

### Base Path: `/v1/questionnaire`

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/{user_id}/sync` | Sync questionnaire responses |
| POST | `/{user_id}/medications/sync` | Sync medications |
| POST | `/{user_id}/sync-all` | Sync all data |
| GET | `/{user_id}` | Get questionnaire responses |
| GET | `/{user_id}/medications` | Get medications |
| GET | `/{user_id}/sync-history` | Get sync history |
| POST | `/{user_id}/medications` | Create medication |
| PUT | `/{user_id}/medications/{medication_id}` | Update medication |
| POST | `/{user_id}/medications/{medication_id}/stop` | Stop medication |
| POST | `/{user_id}/medications/{medication_id}/reactivate` | Reactivate medication |
| POST | `/{user_id}/medications/{medication_id}/pause` | Pause medication |
| POST | `/{user_id}/medications/{medication_id}/resume` | Resume medication |
| DELETE | `/{user_id}/medications/{medication_id}` | Delete medication |
| GET | `/{user_id}/medications/history` | Get medication history |

**Response Models**:
- `SyncResponse`
- `QuestionnaireResponse`
- `MedicationsResponse`
- `MedicationResponse`
- `SyncHistoryResponse`
- `MedicationHistoryResponse`

---

## 7. Patient Dashboard APIs

### Base Path: `/` (root)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/patients` | Get all patients |
| GET | `/patient-info/{user_id}` | Get patient info |
| GET | `/report/{user_id}` | Get patient report |
| GET | `/report/comparison/{user_id}` | Get comparative report |
| GET | `/protocol/{user_id}` | Get protocol |
| POST | `/protocol/{user_id}` | Create/update protocol |
| POST | `/patient/{user_id}/protocol` | Save protocol |
| POST | `/patient/{user_id}/weekly-targets` | Save weekly targets |
| GET | `/notes/{user_id}` | Get patient notes |
| POST | `/notes` | Create note |
| PUT | `/notes/{note_id}` | Update note |
| DELETE | `/notes/{note_id}` | Delete note |
| GET | `/notes/{user_id}/stats` | Get note statistics |
| GET | `/check/{user_id}` | Check patient status |
| POST | `/check/{user_id}` | Update check status |

---

## 8. Lifestyle Information APIs

### Base Path: `/v1/lifestyle` (prefix context)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/{user_id}` | Create lifestyle info |
| GET | `/{user_id}` | Get lifestyle info |
| DELETE | `/{user_id}` | Delete lifestyle info |

**Response**: `LifestyleInfoResponse`

---

## 9. Lifecycle Management APIs

### Base Path: `/v1/lifecycle`

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/{user_id}` | Get lifecycle stage |
| POST | `/{user_id}/stage` | Update lifecycle stage |
| POST | `/{user_id}/mark-active` | Mark user as active |
| POST | `/{user_id}/mark-protocol-ready` | Mark user protocol ready |

---

## 10. Payment APIs

### Base Path: `/v1/payments` (inferred)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/plans` | Get payment plans |
| POST | `/user-plans` | Create user plan |
| POST | `/payments/initiate` | Initiate payment |
| POST | `/payments/webhook` | Handle payment webhook |
| PATCH | `/kit-orders/{kit_order_id}` | Update kit order |
| POST | `/blood-tests` | Create blood test order |
| PATCH | `/blood-tests/{blood_test_id}` | Update blood test |
| POST | `/lab-reports` | Create lab report |

---

## 11. Protocol Generation APIs

### Base Path: `/` (protocol endpoints)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/compute_now` | Compute protocol immediately |
| POST | `/score` | Score patient data |
| POST | `/protocol/generate_complete` | Generate complete protocol |
| POST | `/protocol/preview_params` | Preview protocol parameters |
| POST | `/protocol/calculate_deficit_recommendations` | Calculate deficit |
| POST | `/protocol/analyze_supplements` | Analyze supplements |
| POST | `/protocol/validate_baseline` | Validate baseline data |
| GET | `/protocol/patient_protocols/{patient_name}` | Get patient protocols |
| GET | `/protocol/statistics` | Get protocol statistics |
| GET | `/list_patients` | List patients |

**External Protocol APIs**:
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/external/patients` | Get patients (external) |
| GET | `/api/external/health` | Get health data (external) |
| GET | `/api/external/patient/{patient_id}/reports` | Get patient reports |
| GET | `/api/external/patient/{patient_id}/lifestyle-info` | Get lifestyle info |
| GET | `/api/external/patient/{patient_id}/body-metrics/latest` | Get latest body metrics |
| GET | `/api/external/patient/{patient_id}/protocol/check` | Check protocol status |
| GET | `/api/policy/{policy_name}` | Get policy |
| POST | `/api/patients/{patient_id}/protocol/save` | Save patient protocol |
| POST | `/api/patient/{patient_id}/weekly-targets/save` | Save weekly targets |

---

## 12. S3 Storage APIs

### Base Path: `/` (S3 endpoints)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/upload` | Upload file to S3 |
| GET | `/download-url` | Get S3 download URL |
| GET | `/orphaned-uploads` | Get orphaned uploads |

---

## 13. Staff Authentication APIs

### Base Path: `/` (staff routes)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/signup` | Staff signup |
| POST | `/login` | Staff login |

**Response**: Credentials and auth tokens

---

## 14. Configuration APIs

### Base Path: `/` (config routes)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/video-call-url` | Get video call configuration |

**Response**: `{ "video_call_url": "https://revival365.ddns.net:8080/webview.html" }`

---

---

## Frontend Service APIs

### Overview
Frontend services in React/TypeScript make API calls using centralized `apiClient.ts` with typed error handling.

---

## Core API Client

**File**: `src/services/apiClient.ts`

```typescript
export async function apiFetch<T>(url: string, options?: RequestInit): Promise<T>
```

**Features**:
- Typed responses with generics
- Automatic JSON header injection
- Throws `ApiCallError` on non-2xx responses
- Structured error handling

**Usage**:
```typescript
const data = await apiFetch<Patient[]>('/api/patients');
const result = await apiFetch<void>('/api/notes', { 
  method: 'POST', 
  body: JSON.stringify(note) 
});
```

---

## Frontend Services

### 1. Real API Service
**File**: `src/services/realApi.ts`
- Interfaces with actual backend
- Production data source

### 2. Health Metrics Service
**File**: `src/services/healthMetricsApi.ts`
- Glucose tracking
- Heart rate monitoring
- Sleep data
- Exercise tracking

### 3. Patient Details Service
**File**: `src/services/patientDetailsService.ts`
- Patient demographic information
- Medical history
- Medications

### 4. Patient Selection Service
**File**: `src/services/patientSelectionService.ts`
- Patient list management
- Patient filtering
- Patient switching

### 5. Staff Authentication Service
**File**: `src/services/staffAuthService.ts`
- Staff login/logout
- Token management
- Session handling

### 6. TIR Service
**File**: `src/services/tirService.ts`
- Time in Range calculations
- Glucose profile analysis

### 7. Glucose Dips Service
**File**: `src/services/glucoseDipsService.ts`
- Low glucose event detection
- Dip analysis

### 8. Average Glucose Service
**File**: `src/services/avgGlucoseService.ts`
- Glucose averaging
- Trend analysis

### 9. Food Log Service
**File**: `src/services/foodLogService.ts`
- Food entry logging
- Nutrition tracking

### 10. Metrics Service
**File**: `src/services/metricsService.ts`
- General metrics aggregation
- Dashboard data

### 11. Video Call Service
**File**: `src/services/telecallService.ts`
- Video call integration
- Teleconsultation support

### 12. WebRTC Service
**File**: `src/services/webrtcService.ts`
- WebRTC implementation
- Peer connection management
- Media stream handling

### 13. Signaling Service
**File**: `src/services/signalingService.ts`
- WebSocket signaling
- Call setup/teardown
- Message relay

### 14. Format Service
**File**: `src/services/formatService.ts`
- Data formatting utilities
- Display formatting

---

---

## External APIs

### Overview
The system interfaces with external APIs for:
- Mock protocol engine (Port 9001)
- Internal inter-service communication
- Data aggregation

---

### External API Configuration

**Configuration File**: `src/protocol_engines/protocol_config.py`

```python
API_PORT_8000_BASE = os.getenv("API_PORT_8000_BASE", "http://localhost:8000")
API_PORT_9001_BASE = os.getenv("API_PORT_9001_BASE", "https://v2api.revival365ai.com:9001")
USE_REAL_APIS = os.getenv("USE_REAL_APIS", "true")
REQUEST_TIMEOUT = 30  # seconds
```

---

### 1. Patient Data APIs

**Function**: `fetch_from_api_patients()`

**Endpoint**: `{API_BASE_URL}/api/patients`

**Purpose**: Fetch patient list from FastAPI backend (Port 8000)

**Response Format**:
```json
{
  "success": true,
  "patients": [
    {
      "patient_id": "P001",
      "name": "John Doe",
      "age": 45,
      "has_protocol": false,
      "last_visit": "2026-04-15"
    }
  ]
}
```

---

### 2. Patient Reports API

**Function**: `fetch_from_api_report(patient_id: str)`

**Endpoint**: `{API_BASE_URL}/api/report/{patient_id}`

**Purpose**: Fetch patient medical reports including lab results, medications

**Response Format**:
```json
{
  "success": true,
  "analysis": {
    "hba1c_pct": 7.2,
    "fbg_mgdl": 145,
    "medications": {
      "current_medications": [
        {
          "name": "Metformin",
          "medicationType": "Medication",
          "dosage": "500mg",
          "frequency": "twice daily"
        }
      ]
    }
  }
}
```

---

### 3. Body Metrics API

**Function**: `fetch_from_port_8000_body_metrics(user_id: str)`

**Endpoint**: `{API_PORT_8000_BASE}/v1/body-metrics/{user_id}`

**Purpose**: Fetch body measurements (waist, neck, hip circumference)

**Response Format**: 
```json
[
  {
    "user_id": "U001",
    "waist_cm": 90,
    "neck_cm": 38,
    "hip_cm": 100,
    "timestamp": "2026-04-20"
  }
]
```

---

### 4. Questionnaire API

**Function**: `fetch_from_port_8000_questionnaire(user_id: str)`

**Endpoint**: `{API_PORT_8000_BASE}/v1/questionnaire/{user_id}`

**Purpose**: Fetch patient questionnaire responses (lifestyle, preferences)

**Response Format**:
```json
{
  "user_id": "U001",
  "responses": [
    {
      "question": "Wake time",
      "answer": "06:00"
    }
  ]
}
```

---

### 5. Protocol Check API

**Function**: `check_existing_protocol(patient_id: str)`

**Endpoint**: `{API_BASE_URL}/api/patient/{patient_id}/protocol`

**Purpose**: Check if protocol exists for a patient

**Response Format**:
```json
{
  "success": true,
  "exists": true,
  "protocol": { /* protocol data */ },
  "weekly_targets": { /* targets data */ },
  "timestamp": "2026-04-20T10:30:00Z"
}
```

---

### 6. Protocol Save API

**Function**: `post_protocol_to_external_api(patient_id: str, protocol_data: Dict)`

**Endpoint**: `{API_BASE_URL}/api/patient/{patient_id}/protocol`

**Method**: POST

**Purpose**: Save generated protocol to system

**Request Format**:
```json
{
  "protocol": {
    "patient_id": "P001",
    "baseline": { /* baseline data */ },
    "protocol": { /* complete protocol */ }
  }
}
```

---

### 7. Weekly Targets API

**Function**: `post_weekly_targets_to_external_api(patient_id: str, weekly_targets: Dict)`

**Endpoint**: `{API_BASE_URL}/api/patient/{patient_id}/weekly-targets`

**Method**: POST

**Purpose**: Save weekly targets for patient protocol

**Request Format**:
```json
{
  "weekly_targets": {
    "week": 1,
    "targets": { /* weekly targets */ }
  }
}
```

---

### 8. Mock API (Port 9001)

**Base URL**: `https://v2api.revival365ai.com:9001`

**Purpose**: Fallback mock API for testing without real data

**Endpoints**:
- `GET /api/patients` - Get patient list
- `GET /api/patient/{patient_id}/reports` - Get patient reports
- `GET /api/patient/{patient_id}/protocol` - Check protocol
- `POST /api/patient/{patient_id}/protocol` - Save protocol
- `POST /api/patient/{patient_id}/weekly-targets` - Save targets

---

---

## Authentication & Authorization

### Staff Authentication

**Login Endpoint**: `POST /signup` or `POST /login`

**Request**:
```json
{
  "username": "staff_member",
  "password": "secure_password",
  "email": "staff@healthsync.com"
}
```

**Response**:
```json
{
  "access_token": "jwt_token_here",
  "token_type": "bearer",
  "user_id": "S001"
}
```

### Token Management

- Tokens stored in localStorage (frontend)
- Included in Authorization header: `Bearer {token}`
- Default JWT implementation

### Patient Privacy

- Patient data access controlled by user_id parameter
- Staff can access only assigned patients
- Role-based access control (RBAC) implementation pending

---

---

## API Configuration

### Environment Variables

```bash
# Backend API Configuration
API_PORT_8000_BASE=http://localhost:8000
API_PORT_9001_BASE=https://v2api.revival365ai.com:9001
USE_REAL_APIS=true
REQUEST_TIMEOUT=30

# Authentication
EXTERNAL_API_KEY=your_api_key_here

# Database
DATABASE_URL=postgresql://user:password@localhost/healthsync

# S3 Storage
AWS_BUCKET_NAME=healthsync-uploads
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=key
AWS_SECRET_ACCESS_KEY=secret

# Video Call
VIDEO_CALL_URL=https://revival365.ddns.net:8080/webview.html
```

### CORS Configuration

**Enabled Origins**:
- http://localhost:3000 (development)
- http://localhost:5173 (Vite dev server)
- https://healthsync.app (production)

### Rate Limiting

- Default: Not yet implemented
- Recommended: 100 requests/minute per IP

### Error Handling

**Common Error Codes**:

| Code | Message | Resolution |
|------|---------|-----------|
| 400 | Bad Request | Check request format/parameters |
| 401 | Unauthorized | Invalid/missing authentication token |
| 403 | Forbidden | Insufficient permissions |
| 404 | Not Found | Resource doesn't exist |
| 409 | Conflict | Resource already exists |
| 500 | Server Error | Backend error - check logs |
| 503 | Service Unavailable | Service is down/overloaded |

---

## API Versioning

- **Current Version**: v1
- **API Path Pattern**: `/v1/resource`
- **Backward Compatibility**: Maintained for 2 major versions

---

## Documentation Links

- [OpenAPI/Swagger](http://localhost:8000/docs)
- [ReDoc](http://localhost:8000/redoc)
- [Backend Codebase](./fastapi-backend/src/routes/)
- [Frontend Services](./frontend/src/services/)

---

**End of Documentation**

For updates or corrections, please update this document and commit changes to the repository.
