# HealthSync API Map

## Versioning And Prefixes

Backend route prefixes are built through `api_path(...)`, which currently maps most backend endpoints under `/v1/...`. Some protocol paths include nested `/protocol/...` segments because they were consolidated from a legacy protocol service.

Use the generated Swagger UI during development for exact request and response schemas:

```text
http://localhost:8000/docs
```

## Backend Health

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/healthz` | Shallow process health check |
| `GET` | `/readyz` | Readiness check for required dependencies: PostgreSQL TCP reachability and Redis `PING` |
| `GET` | `/health/deep` | Diagnostic health report for required dependencies and integration configuration |

## FastAPI Backend Routes

### Health Ingestion And Metrics

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/health/samples/upload` | Ingest raw health samples and trigger daily compute |
| `GET` | `/v1/health/metrics/daily` | Read computed daily metrics |
| `POST` | `/v1/health/metrics/daily` | Upsert daily metrics from backend jobs |
| `POST` | `/v1/health/compute` | Recompute daily metrics for selected `YYYYMMDD` days |
| `GET` | `/v1/health/users/batch/glucose` | Fetch glucose readings for multiple users |

### Health Readings

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/health/users/{user_id}/glucose` | Glucose readings |
| `GET` | `/v1/health/users/{user_id}/agp` | Ambulatory glucose profile |
| `GET` | `/v1/health/users/{user_id}/glucose-metrics` | Glucose summaries |
| `GET` | `/v1/health/users/{user_id}/heart-rate` | Heart rate |
| `GET` | `/v1/health/users/{user_id}/hrv` | HRV |
| `GET` | `/v1/health/users/{user_id}/spo2` | SpO2 |
| `GET` | `/v1/health/users/{user_id}/respiratory-rate` | Respiratory rate |
| `GET` | `/v1/health/users/{user_id}/blood-pressure` | Blood pressure |
| `GET` | `/v1/health/users/{user_id}/steps` | Steps |
| `GET` | `/v1/health/users/{user_id}/energy` | Energy |
| `GET` | `/v1/health/users/{user_id}/distance` | Distance |
| `GET` | `/v1/health/users/{user_id}/sleep` | Sleep |
| `GET` | `/v1/health/users/{user_id}/temperature` | Temperature |

### Reports And Clinical Audit

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/health/users/{user_id}/progress` | Progress summary |
| `POST` | `/v1/health/report/{user_id}/xml` | Upload/process XML lab report |
| `GET` | `/v1/health/report/{user_id}` | Latest report |
| `GET` | `/v1/health/users/{user_id}/clinical-audit` | Clinical audit data |

### Nutrition

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/nutrition/meals` | Create/log a meal |
| `POST` | `/v1/nutrition/meals/{mealId}/nutrients` | Upsert nutrients for a meal |
| `POST` | `/v1/nutrition/meals/upload` | Upload meal image |
| `GET` | `/v1/nutrition/meals` | List meals |
| `GET` | `/v1/nutrition/users/{user_id}/food-iq` | Food IQ data |

### Dashboard

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/dashboard/patients` | Staff patient list |
| `GET` | `/v1/dashboard/patient-info/{user_id}` | Patient details |
| `GET` | `/v1/dashboard/reports/{user_id}` | Patient reports list |
| `GET` | `/v1/dashboard/report/{user_id}` | Patient report |
| `GET` | `/v1/dashboard/report/comparison/{user_id}` | Report comparison |
| `GET` | `/v1/dashboard/protocol/{user_id}` | Get stored protocol |
| `POST` | `/v1/dashboard/protocol/{user_id}` | Save dashboard protocol |
| `POST` | `/v1/dashboard/patient/{user_id}/protocol` | Save patient protocol |
| `POST` | `/v1/dashboard/patient/{user_id}/weekly-targets` | Save weekly targets |
| `GET` | `/v1/dashboard/notes/{user_id}` | List patient notes |
| `POST` | `/v1/dashboard/notes` | Create note |
| `PUT` | `/v1/dashboard/notes/{note_id}` | Update note |
| `DELETE` | `/v1/dashboard/notes/{note_id}` | Delete note |
| `GET` | `/v1/dashboard/notes/{user_id}/stats` | Note stats |
| `GET` | `/v1/dashboard/check/{user_id}` | Daily check status |
| `POST` | `/v1/dashboard/check/{user_id}` | Save daily check |

### VoiceGluco Assistant

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/voicegluco` | Serve the VoiceGluco controller UI |
| `GET` | `/voicegluco/harness` | Serve the widget renderer used by the controller |
| `POST` | `/v1/voicegluco/chat` | Route a natural-language health question, fetch real backend data, and return a grounded answer plus widget payload |

`POST /v1/voicegluco/chat` accepts a JSON body with these main fields:

| Field | Purpose |
|---|---|
| `message` | User question, such as `current glucose`, `show blood pressure`, or `change my step goal` |
| `userId` | Optional patient ID. Empty or omitted selects the latest patient with CGM data when metric data is required |
| `timezone` | IANA timezone for date-window interpretation |
| `dateMode` | Date-window mode, commonly automatic latest data or custom dates |
| `startDate`, `endDate` | Optional custom date bounds |

The response includes:

| Field | Purpose |
|---|---|
| `spokenAnswer` | User-facing answer grounded in backend data or a safe fallback |
| `widgetId` | Widget selected by the intent router, for example `W-01`, `W-09`, `W-25`, `W-33`, or `W-35` |
| `widgetSpec` | Renderer payload containing widget title, subtitle, labels, and data |
| `dataQuality` | Data source and completeness details, including partial or empty-data reasons |
| `intent` | Internal routed intent name for audit/debugging |

The endpoint uses real HealthSync repositories for metric answers. It does not use browser-side mock data or random answer generation.

### Protocol

All paths below are prefixed by `/v1/protocol`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/external/patients` | Fetch external patient list |
| `GET` | `/external/health` | Check external API health |
| `GET` | `/external/patient/{patient_id}/reports` | Fetch and transform external reports |
| `GET` | `/external/patient/{patient_id}/lifestyle-info` | Fetch external lifestyle info |
| `GET` | `/external/patient/{patient_id}/body-metrics/latest` | Fetch latest body metrics |
| `GET` | `/external/patient/{patient_id}/protocol/check` | Check external protocol |
| `GET` | `/policy/{policy_name}` | Read protocol policy JSON |
| `POST` | `/compute_now` | Compute current protocol state |
| `POST` | `/score` | Score protocol |
| `POST` | `/protocol/generate_complete` | Generate and store complete protocol |
| `POST` | `/protocol/preview_params` | Preview macro/deficit params |
| `POST` | `/protocol/calculate_deficit_recommendations` | Calculate deficit recommendations |
| `POST` | `/protocol/analyze_supplements` | Analyze supplement recommendations |
| `POST` | `/protocol/validate_baseline` | Validate enhanced baseline |
| `GET` | `/protocol/patient_protocols/{patient_name}` | List protocols for patient |
| `GET` | `/protocol/statistics` | Protocol statistics |
| `GET` | `/list_patients` | List protocol patients |
| `POST` | `/patients/{patient_id}/protocol/save` | Publish protocol externally |
| `POST` | `/patient/{patient_id}/weekly-targets/save` | Publish weekly targets externally |

### Users And Staff

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/users` | Create user |
| `POST` | `/v1/users/profile` | Create/update profile |
| `PATCH` | `/v1/users/call-token` | Update call token |
| `GET` | `/v1/users/fetchtrackedusers` | Fetch tracked users |
| `PATCH` | `/v1/users/{user_id}/targets` | Update user targets |
| `GET` | `/v1/users/{user_id}/targets` | Get user targets |
| `GET` | `/v1/users/{user_id}/bootstrap` | Bootstrap data |
| `POST` | `/v1/staff/signup` | Staff signup |
| `POST` | `/v1/staff/login` | Staff login |

### Questionnaire And Medications

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/questionnaire/{user_id}/sync` | Sync questionnaire |
| `POST` | `/v1/questionnaire/{user_id}/medications/sync` | Sync medications |
| `POST` | `/v1/questionnaire/{user_id}/sync-all` | Sync questionnaire and medications |
| `GET` | `/v1/questionnaire/templates/active` | Active questionnaire template |
| `GET` | `/v1/questionnaire/{user_id}` | Questionnaire data |
| `POST` | `/v1/questionnaire/{user_id}/sessions` | Create session |
| `GET` | `/v1/questionnaire/{user_id}/sessions` | List sessions |
| `GET` | `/v1/questionnaire/sessions/{session_id}` | Get session |
| `PUT` | `/v1/questionnaire/sessions/{session_id}` | Update session |
| `GET` | `/v1/questionnaire/{user_id}/medications` | List medications |
| `POST` | `/v1/questionnaire/{user_id}/medications` | Create medication |
| `PUT` | `/v1/questionnaire/{user_id}/medications/{medication_id}` | Update medication |
| `POST` | `/v1/questionnaire/{user_id}/medications/{medication_id}/stop` | Stop medication |
| `POST` | `/v1/questionnaire/{user_id}/medications/{medication_id}/reactivate` | Reactivate medication |
| `POST` | `/v1/questionnaire/{user_id}/medications/{medication_id}/pause` | Pause medication |
| `POST` | `/v1/questionnaire/{user_id}/medications/{medication_id}/resume` | Resume medication |
| `DELETE` | `/v1/questionnaire/{user_id}/medications/{medication_id}` | Delete medication |
| `GET` | `/v1/questionnaire/{user_id}/medications/history` | Medication history |
| `GET` | `/v1/questionnaire/{user_id}/sync-history` | Sync history |

### Body Metrics, Lifestyle, Devices

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/v1/body-metrics/{user_id}` | Create body metric |
| `GET` | `/v1/body-metrics/{user_id}` | List body metrics |
| `GET` | `/v1/body-metrics/{user_id}/latest` | Latest body metric |
| `PUT` | `/v1/body-metrics/{user_id}/{metric_id}` | Update body metric |
| `DELETE` | `/v1/body-metrics/{user_id}/{metric_id}` | Delete body metric |
| `POST` | `/v1/lifestyle-info/{user_id}` | Create/update lifestyle info |
| `GET` | `/v1/lifestyle-info/{user_id}` | Get lifestyle info |
| `DELETE` | `/v1/lifestyle-info/{user_id}` | Delete lifestyle info |
| `POST` | `/v1/devices` | Register device |
| `POST` | `/v1/devices/fitness_bands/{bandSerial}/battery` | Update band battery |
| `GET` | `/v1/devices/history` | Device history |

### Lifecycle, Journey, Phases, Eligibility

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/lifecycle/{user_id}` | Lifecycle state |
| `POST` | `/v1/lifecycle/{user_id}/stage` | Set lifecycle stage |
| `POST` | `/v1/lifecycle/{user_id}/mark-active` | Mark active |
| `POST` | `/v1/lifecycle/{user_id}/mark-protocol-ready` | Mark protocol ready |
| `GET` | `/v1/users/{user_id}/journey` | Journey payload |
| `GET` | `/v1/users/{user_id}/journey/current` | Current journey state |
| `GET` | `/v1/users/{user_id}/journey/progress` | Journey progress |
| `PATCH` | `/v1/users/{user_id}/journey/{milestone_key}` | Update milestone |
| `POST` | `/v1/users/{user_id}/journey/{milestone_key}/unlock` | Unlock milestone |
| `POST` | `/v1/users/{user_id}/journey/{milestone_key}/complete` | Complete milestone |
| `GET` | `/v1/phases/{user_id}` | Phase state |
| `POST` | `/v1/phases/{user_id}/enroll` | Enroll in phase engine |
| `POST` | `/v1/phases/{user_id}/confirm-baseline` | Confirm baseline |
| `POST` | `/v1/phases/{user_id}/mark-medications-tapered` | Mark medication taper |
| `POST` | `/v1/phases/{user_id}/confirm-advance` | Confirm phase advance |
| `POST` | `/v1/phases/{user_id}/override-status` | Override phase status |
| `POST` | `/v1/phases/{user_id}/evaluate` | Evaluate phase |
| `GET` | `/v1/eligibility/criteria` | List exclusion criteria |
| `GET` | `/v1/eligibility/user/{user_id}` | User exclusions |
| `POST` | `/v1/eligibility/user/{user_id}/add-exclusion` | Add user exclusion |
| `POST` | `/v1/eligibility/user-exclusion/{exclusion_status_id}/review` | Review exclusion |
| `GET` | `/v1/eligibility/user/{user_id}/summary` | Eligibility summary |
| `POST` | `/v1/eligibility/user/{user_id}/set-decision` | Set eligibility decision |
| `GET` | `/v1/eligibility/user/{user_id}/check` | Eligibility check |

### Appointments And Availability

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/appointments/slots` | Free slots for a doctor |
| `POST` | `/v1/appointments` | Book appointment |
| `GET` | `/v1/appointments` | List appointments |
| `GET` | `/v1/appointments/{appointment_id}` | Get appointment |
| `DELETE` | `/v1/appointments/{appointment_id}` | Cancel appointment |
| `PUT` | `/v1/appointments/{appointment_id}/reschedule` | Reschedule appointment |
| `GET` | `/v1/upcoming` | Upcoming events |
| `POST` | `/v1/availability/{doctor_id}` | Mark availability/leave |
| `PUT` | `/v1/availability/{doctor_id}` | Update availability |
| `POST` | `/v1/availability/{doctor_id}/week-pattern` | Set weekly pattern |
| `POST` | `/v1/availability/{doctor_id}/year-schedule` | Generate yearly schedule |
| `GET` | `/v1/availability/{doctor_id}` | Get availability |
| `DELETE` | `/v1/availability/{doctor_id}` | Delete availability |
| `GET` | `/v1/availability/{doctor_id}/week-pattern` | Get weekly pattern |
| `POST` | `/v1/calendars` | Create doctor calendar |
| `DELETE` | `/v1/calendars/{doctor_id}/events` | Delete doctor calendar events |

### Payments And Storage

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/commercial/plans` | List commercial plans |
| `POST` | `/v1/commercial/user-plans` | Assign user plan |
| `POST` | `/v1/commercial/payments/initiate` | Initiate payment |
| `POST` | `/v1/commercial/payments/webhook` | Payment webhook |
| `PATCH` | `/v1/commercial/kit-orders/{kit_order_id}` | Update kit order |
| `POST` | `/v1/commercial/blood-tests` | Create blood test |
| `PATCH` | `/v1/commercial/blood-tests/{blood_test_id}` | Update blood test |
| `POST` | `/v1/commercial/lab-reports` | Create lab report |
| `POST` | `/v1/payments/create-order` | Create Razorpay order |
| `POST` | `/v1/payments/verify` | Verify Razorpay payment |
| `POST` | `/v1/s3/upload` | Upload file to S3 |
| `GET` | `/v1/s3/download-url` | Generate download URL |
| `GET` | `/v1/s3/orphaned-uploads` | Inspect orphaned uploads |
| `GET` | `/v1/config/video-call-url` | Get video call URL |

## Headers

Many patient-scoped routes require:

```text
x-user-id: <user id>
```

Staff-authenticated routes may use:

```text
Authorization: <token>
```

The frontend `apiFetch()` helper injects the stored authorization token automatically.

## WebRTC Signaling REST API

Base URL defaults to:

```text
http://localhost:8080/api
```

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Signaling health check |
| `POST` | `/calls/initiate` | Create call ID and send push notification |
| `POST` | `/calls/terminate` | Terminate call |
| `POST` | `/calls/analytics` | Submit call quality analytics |
| `GET` | `/push/poll/:webToken` | Poll web push queue for test clients |
| `POST` | `/leave-call` | HTTP fallback for leave-call notification |

## WebRTC WebSocket Messages

WebSocket server defaults to port `8081`.

Client-to-server:

```json
{"type": "register", "userId": "doctor-1", "callId": "uuid"}
{"type": "offer", "offer": {}}
{"type": "answer", "answer": {}}
{"type": "ice-candidate", "candidate": {}}
{"type": "leave-call", "reason": "peer_left"}
```

Server-to-client:

```json
{"type": "registered", "userId": "doctor-1", "callId": "uuid", "role": "doctor"}
{"type": "patient-connected", "callId": "uuid"}
{"type": "offer", "offer": {}}
{"type": "answer", "answer": {}}
{"type": "ice-candidate", "candidate": {}}
{"type": "call-ended", "reason": "peer_left"}
{"type": "error", "error": "message"}
```
