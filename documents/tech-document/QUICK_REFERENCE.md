# HealthSync API Quick Reference

**Fast lookup guide for common API endpoints and usage**

---

## 🚀 Quick Start

### Base URL
```
http://localhost:8000 (local development)
https://api.healthsync.app (production)
```

### Authentication Header
```
Authorization: Bearer {jwt_token}
Content-Type: application/json
```

---

## 📋 API Endpoints by Category

### User Management (6 endpoints)
```
POST   /v1/users                        # Create user
POST   /v1/users/profile                # Update profile
PATCH  /v1/users/call-token             # Update call token
GET    /v1/users/fetchtrackedusers      # Get tracked users
PATCH  /v1/users/{user_id}/targets      # Update targets
GET    /v1/users/{user_id}/targets      # Get targets
```

### Health Metrics (18 endpoints)
```
POST   /v1/health/samples/upload        # Upload health samples
POST   /v1/health/metrics/daily         # Create daily metrics
GET    /v1/health/metrics/daily         # Get daily metrics
POST   /v1/health/compute               # Compute metrics
GET    /v1/health/users/{id}/glucose    # Get glucose data
GET    /v1/health/users/{id}/agp        # Get AGP report
GET    /v1/health/users/{id}/heart-rate # Get heart rate
GET    /v1/health/users/{id}/hrv        # Get HRV data
GET    /v1/health/users/{id}/spo2       # Get SpO2 data
GET    /v1/health/users/{id}/blood-pressure  # Get BP
GET    /v1/health/users/{id}/steps      # Get steps
GET    /v1/health/users/{id}/sleep      # Get sleep data
GET    /v1/health/users/{id}/progress   # Get progress
POST   /v1/health/report/{id}/xml       # Generate XML report
GET    /v1/health/users/batch/glucose   # Batch glucose query
```

### Body Metrics (5 endpoints)
```
POST   /v1/body-metrics/{user_id}              # Create metric
GET    /v1/body-metrics/{user_id}              # Get all metrics
GET    /v1/body-metrics/{user_id}/latest       # Get latest
PUT    /v1/body-metrics/{user_id}/{metric_id}  # Update metric
DELETE /v1/body-metrics/{user_id}/{metric_id}  # Delete metric
```

### Device Management (3 endpoints)
```
POST   /v1/devices                                          # Register device
POST   /v1/devices/fitness_bands/{serial}/battery          # Update battery
GET    /v1/devices/history                                 # Get history
```

### Nutrition (5 endpoints)
```
POST   /v1/nutrition/meals                     # Create meal
POST   /v1/nutrition/meals/{id}/nutrients      # Add nutrients
POST   /v1/nutrition/meals/upload              # Upload meal photo
GET    /v1/nutrition/meals                     # Get meals
GET    /v1/nutrition/users/{id}/food-iq        # Get food-iq
```

### Questionnaire & Medications (14 endpoints)
```
POST   /v1/questionnaire/{id}/sync             # Sync responses
POST   /v1/questionnaire/{id}/medications/sync # Sync medications
POST   /v1/questionnaire/{id}/sync-all         # Sync all
GET    /v1/questionnaire/{id}                  # Get responses
GET    /v1/questionnaire/{id}/medications      # Get medications
GET    /v1/questionnaire/{id}/sync-history     # Get sync history
POST   /v1/questionnaire/{id}/medications      # Create medication
PUT    /v1/questionnaire/{id}/medications/{mid}        # Update med
POST   /v1/questionnaire/{id}/medications/{mid}/stop   # Stop med
POST   /v1/questionnaire/{id}/medications/{mid}/pause  # Pause med
POST   /v1/questionnaire/{id}/medications/{mid}/resume # Resume med
POST   /v1/questionnaire/{id}/medications/{mid}/reactivate  # Reactivate
DELETE /v1/questionnaire/{id}/medications/{mid}        # Delete med
GET    /v1/questionnaire/{id}/medications/history      # Get history
```

### Patient Dashboard (14 endpoints)
```
GET    /patients                        # Get all patients
GET    /patient-info/{user_id}          # Get patient info
GET    /report/{user_id}                # Get report
GET    /report/comparison/{user_id}     # Get comparison
GET    /protocol/{user_id}              # Get protocol
POST   /protocol/{user_id}              # Create protocol
POST   /patient/{user_id}/protocol      # Save protocol
POST   /patient/{user_id}/weekly-targets # Save targets
GET    /notes/{user_id}                 # Get notes
POST   /notes                           # Create note
PUT    /notes/{note_id}                 # Update note
DELETE /notes/{note_id}                 # Delete note
GET    /notes/{user_id}/stats           # Get note stats
GET    /check/{user_id}                 # Check status
POST   /check/{user_id}                 # Update status
```

### Lifestyle (3 endpoints)
```
POST   /v1/lifestyle/{user_id}          # Create lifestyle
GET    /v1/lifestyle/{user_id}          # Get lifestyle
DELETE /v1/lifestyle/{user_id}          # Delete lifestyle
```

### Lifecycle (4 endpoints)
```
GET    /v1/lifecycle/{user_id}          # Get stage
POST   /v1/lifecycle/{user_id}/stage    # Update stage
POST   /v1/lifecycle/{user_id}/mark-active      # Mark active
POST   /v1/lifecycle/{user_id}/mark-protocol-ready  # Mark protocol ready
```

### Payments (8 endpoints)
```
GET    /plans                           # Get plans
POST   /user-plans                      # Create user plan
POST   /payments/initiate               # Initiate payment
POST   /payments/webhook                # Payment webhook
PATCH  /kit-orders/{id}                 # Update kit order
POST   /blood-tests                     # Create blood test
PATCH  /blood-tests/{id}                # Update blood test
POST   /lab-reports                     # Create lab report
```

### Protocol Generation (10 endpoints)
```
POST   /compute_now                     # Compute protocol
POST   /score                           # Score patient
POST   /protocol/generate_complete      # Generate protocol
POST   /protocol/preview_params         # Preview params
POST   /protocol/calculate_deficit_recommendations # Calc deficit
POST   /protocol/analyze_supplements    # Analyze supplements
POST   /protocol/validate_baseline      # Validate baseline
GET    /protocol/patient_protocols/{name}  # Get protocols
GET    /protocol/statistics             # Get statistics
GET    /list_patients                   # List patients
```

### S3 Storage (3 endpoints)
```
POST   /upload                          # Upload file
GET    /download-url                    # Get download URL
GET    /orphaned-uploads                # Get orphaned files
```

### Staff Authentication (2 endpoints)
```
POST   /signup                          # Staff signup
POST   /login                           # Staff login
```

### Configuration (1 endpoint)
```
GET    /video-call-url                  # Get video call URL
```

---

## 🔑 Common Parameters

### Query Parameters
```
?user_id=U12345              # Filter by user
?date=2026-04-22             # Filter by date
?date_from=2026-04-01        # Date range start
?date_to=2026-04-22          # Date range end
?limit=50                    # Results per page
?offset=0                    # Pagination offset
?status=active               # Filter by status
?sort_by=date_desc           # Sort order
```

### Path Parameters
```
{user_id}                    # User identifier (U12345)
{patient_id}                 # Patient identifier (P001)
{metric_id}                  # Metric identifier
{medication_id}              # Medication identifier
{note_id}                    # Note identifier
{blood_test_id}              # Blood test identifier
```

---

## 📊 Common Request Bodies

### Create Health Metric
```json
{
  "user_id": "U12345",
  "date": "2026-04-22",
  "metrics": {
    "glucose_avg": 135,
    "heart_rate_avg": 72,
    "steps": 8500,
    "sleep_hours": 7.5
  }
}
```

### Create Body Metric
```json
{
  "weight_kg": 80,
  "height_cm": 175,
  "waist_cm": 90,
  "body_fat_percent": 22.5,
  "measurement_date": "2026-04-22"
}
```

### Create Medication
```json
{
  "name": "Metformin",
  "dosage": "500mg",
  "frequency": "twice daily",
  "start_date": "2026-04-20",
  "prescriber": "Dr. Smith"
}
```

### Create Meal
```json
{
  "user_id": "U12345",
  "meal_type": "breakfast",
  "meal_time": "2026-04-22T08:00:00Z",
  "estimated_calories": 450,
  "description": "Oatmeal with berries"
}
```

### Create Note
```json
{
  "user_id": "U12345",
  "content": "Patient improving well",
  "note_type": "clinical",
  "tags": ["progress"]
}
```

---

## 🎯 HTTP Status Codes

| Code | Meaning |
|------|---------|
| 200 | Success (GET, PUT, PATCH) |
| 201 | Created (POST) |
| 204 | No Content (DELETE) |
| 400 | Bad Request (validation error) |
| 401 | Unauthorized (missing/invalid token) |
| 403 | Forbidden (insufficient permissions) |
| 404 | Not Found (resource doesn't exist) |
| 409 | Conflict (resource already exists) |
| 500 | Server Error |

---

## 🔒 Authentication

### Get JWT Token
```bash
curl -X POST http://localhost:8000/login \
  -H "Content-Type: application/json" \
  -d '{"username":"doctor","password":"password"}'
```

### Use Token
```bash
curl -X GET http://localhost:8000/patients \
  -H "Authorization: Bearer eyJ0eXAiOiJKV1QiLCJhbGc..."
```

---

## 📱 Frontend Service Usage

### Using API Client
```typescript
import { apiFetch } from '@/services/apiClient';

// GET request
const patients = await apiFetch<Patient[]>('/api/patients');

// POST request
const result = await apiFetch<CreateResponse>('/api/notes', {
  method: 'POST',
  body: JSON.stringify({ user_id: 'U12345', content: 'Note' })
});

// Error handling
try {
  const data = await apiFetch<T>('/api/endpoint');
} catch (error) {
  if (error instanceof ApiCallError) {
    console.error(`HTTP ${error.statusCode}: ${error.apiError.message}`);
  }
}
```

---

## 🧪 Testing with cURL

### Get All Patients
```bash
curl -X GET http://localhost:8000/patients \
  -H "Authorization: Bearer {token}"
```

### Get User's Glucose Data
```bash
curl -X GET "http://localhost:8000/v1/health/users/U12345/glucose?date_from=2026-04-01&date_to=2026-04-22" \
  -H "Authorization: Bearer {token}"
```

### Create Health Metric
```bash
curl -X POST http://localhost:8000/v1/health/metrics/daily \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{
    "user_id": "U12345",
    "date": "2026-04-22",
    "metrics": {
      "glucose_avg": 135,
      "steps": 8500
    }
  }'
```

### Create Medication
```bash
curl -X POST http://localhost:8000/v1/questionnaire/U12345/medications \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{
    "name": "Metformin",
    "dosage": "500mg",
    "frequency": "twice daily",
    "start_date": "2026-04-20"
  }'
```

### Create Note
```bash
curl -X POST http://localhost:8000/notes \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{
    "user_id": "U12345",
    "content": "Patient showing good progress",
    "note_type": "clinical"
  }'
```

---

## 🔗 Related APIs

### Patient Info → Health Metrics Flow
```
1. GET /patient-info/{user_id}           # Get patient details
2. GET /v1/health/users/{id}/glucose     # Get glucose readings
3. GET /v1/health/users/{id}/agp         # Get AGP analysis
4. POST /v1/health/report/{id}/xml       # Generate report
```

### Medication Management Flow
```
1. GET /v1/questionnaire/{id}/medications        # List medications
2. POST /v1/questionnaire/{id}/medications       # Add medication
3. POST /v1/questionnaire/{id}/medications/{id}/pause  # Pause med
4. POST /v1/questionnaire/{id}/medications/{id}/resume # Resume med
5. GET /v1/questionnaire/{id}/medications/history # Get history
```

### Protocol Generation Flow
```
1. GET /patient-info/{id}                        # Get patient info
2. GET /v1/body-metrics/{id}/latest              # Get latest metrics
3. POST /protocol/validate_baseline              # Validate data
4. POST /protocol/generate_complete              # Generate protocol
5. POST /patient/{id}/protocol                   # Save protocol
```

---

## 📈 Response Examples

### Success Response
```json
{
  "user_id": "U12345",
  "data": { /* requested data */ },
  "timestamp": "2026-04-22T10:30:00Z"
}
```

### Error Response
```json
{
  "error": "validation_error",
  "message": "Email already exists",
  "details": { "field": "email" }
}
```

### Paginated Response
```json
{
  "data": [ /* items */ ],
  "total": 100,
  "limit": 50,
  "offset": 0,
  "has_more": true
}
```

---

## 🚨 Common Errors & Solutions

| Error | Cause | Solution |
|-------|-------|----------|
| 401 Unauthorized | Missing/invalid token | Login and get new token |
| 403 Forbidden | No access to resource | Check permissions |
| 404 Not Found | Resource doesn't exist | Verify user_id/resource_id |
| 400 Bad Request | Invalid data format | Check request body |
| 409 Conflict | Resource already exists | Update instead of create |

---

## 💡 Pro Tips

1. **Use Swagger UI** for interactive testing: http://localhost:8000/docs
2. **Check error details** for specific validation messages
3. **Test with sample data** in README.md examples
4. **Use batch endpoints** for bulk queries when available
5. **Cache responses** to reduce API calls
6. **Implement pagination** for large result sets

---

## 📖 Full Documentation

For complete details, see:
- **API_DOCUMENTATION.md** - Overview of all systems
- **API_ENDPOINTS_DETAILED.md** - Complete specifications with examples
- **README.md** - Navigation and structure guide

---

**Last Updated**: April 22, 2026  
**Version**: 1.0
