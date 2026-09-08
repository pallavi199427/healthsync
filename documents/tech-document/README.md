# HealthSync Technical Documentation

**Complete Technical API & System Documentation**

---

## 📁 Documentation Structure

This folder contains comprehensive technical documentation for the HealthSync platform, organized into sections:

### Files Included

1. **API_DOCUMENTATION.md** - High-level overview of all APIs organized by functionality
   - Backend API structure
   - Frontend services
   - External APIs
   - Authentication & Authorization
   - Configuration

2. **API_ENDPOINTS_DETAILED.md** - Detailed specifications with input/output examples for each endpoint
   - Complete request/response examples for all 100+ endpoints
   - Error responses
   - Authentication requirements
   - Query parameters and options
   - Organized by feature section

3. **README.md** (this file) - Navigation and usage guide

---

## 🎯 Quick Navigation

### By Functionality

#### Patient Management
- User Management APIs (Create, Update, Profile, Targets)
- Patient Dashboard APIs
- Lifecycle Management

#### Health Monitoring
- Health Metrics APIs (Glucose, Heart Rate, HRV, etc.)
- Body Metrics APIs
- Device Management APIs
- Health Reports & Analysis

#### Treatment & Medications
- Questionnaire & Medications APIs
- Protocol Generation APIs
- Treatment Plan Management

#### Lifestyle & Nutrition
- Lifestyle Information APIs
- Nutrition & Food Logging APIs
- Progress Tracking

#### Administrative
- Staff Authentication APIs
- Payment & Billing APIs
- Configuration APIs
- S3 Storage APIs

---

## 📊 API Statistics

| Category | Count | Status |
|----------|-------|--------|
| **User Management** | 6 | ✅ Active |
| **Health Metrics** | 18 | ✅ Active |
| **Body Metrics** | 5 | ✅ Active |
| **Device Management** | 3 | ✅ Active |
| **Nutrition** | 5 | ✅ Active |
| **Questionnaire/Medications** | 14 | ✅ Active |
| **Patient Dashboard** | 14 | ✅ Active |
| **Lifestyle** | 3 | ✅ Active |
| **Lifecycle** | 4 | ✅ Active |
| **Payments** | 8 | ✅ Active |
| **Protocol Generation** | 10 | ✅ Active |
| **S3 Storage** | 3 | ✅ Active |
| **Staff Authentication** | 2 | ✅ Active |
| **Configuration** | 1 | ✅ Active |
| **TOTAL** | **118** | ✅ Active |

---

## 🔌 Backend Architecture

### Technology Stack
- **Framework**: FastAPI (Python)
- **Port**: 8000
- **Database**: PostgreSQL (configurable)
- **ORM**: SQLAlchemy
- **Authentication**: JWT Tokens
- **Storage**: AWS S3

### API Organization

```
/v1/users                    - User management
/v1/health                   - Health metrics
/v1/body-metrics             - Body measurements
/v1/devices                  - Device management
/v1/nutrition                - Nutrition tracking
/v1/questionnaire            - Patient questionnaire & medications
/v1/lifestyle                - Lifestyle information
/v1/lifecycle                - User lifecycle stages
/                            - Patient dashboard, payments, protocols
```

---

## 🎨 Frontend Architecture

### Technology Stack
- **Framework**: React 18+
- **Language**: TypeScript
- **Build Tool**: Vite
- **Dev Server**: Port 3000/5173

### Service Organization

```
src/services/
├── apiClient.ts              - Centralized API client with typed error handling
├── realApi.ts                - Main API service
├── healthMetricsApi.ts       - Health metrics queries
├── patientDetailsService.ts  - Patient information
├── patientSelectionService.ts - Patient selection
├── staffAuthService.ts       - Staff authentication
├── tirService.ts             - Time in Range calculations
├── glucoseDipsService.ts     - Low glucose analysis
├── avgGlucoseService.ts      - Glucose averaging
├── foodLogService.ts         - Meal logging
├── metricsService.ts         - Metrics aggregation
├── telecallService.ts        - Video call integration
├── webrtcService.ts          - WebRTC implementation
├── signalingService.ts       - Call signaling
└── formatService.ts          - Data formatting
```

---

## 🔐 Authentication

### Staff Authentication Flow

1. **Signup**: `POST /signup`
2. **Login**: `POST /login`
3. **Token Management**: JWT tokens in Authorization header
4. **Token Format**: `Authorization: Bearer {token}`

### Patient Data Access

- Controlled by user_id parameter in API calls
- Role-based access control (RBAC) implementation
- Token stored in localStorage (frontend)

---

## 🌐 External APIs

### Port 8000 (Internal FastAPI)
- Primary source for real patient data
- Endpoints accessed by protocol engine
- Uses real database

### Port 9001 (Mock API)
- Fallback testing environment
- `https://v2api.revival365ai.com:9001`
- Mock data for development

### Key External Calls
- `/api/patients` - Patient list
- `/api/report/{patient_id}` - Patient reports
- `/api/patient/{patient_id}/protocol` - Protocol management
- `/api/patient/{patient_id}/weekly-targets` - Weekly targets

---

## 📝 Common Request/Response Patterns

### Success Response (2xx)
```json
{
  "success": true,
  "data": { /* response data */ },
  "timestamp": "2026-04-22T10:30:00Z"
}
```

### Error Response (4xx/5xx)
```json
{
  "error": "error_code",
  "message": "Human readable message",
  "details": { /* optional detailed error info */ }
}
```

### Standard Headers
```
Content-Type: application/json
Authorization: Bearer {token}
```

---

## 🛠️ Development Guide

### Running Locally

**Backend**:
```bash
cd fastapi-backend
python -m uvicorn src.main:app --reload --port 8000
```

**Frontend**:
```bash
cd frontend
npm install
npm run dev  # Runs on port 5173
```

### Environment Configuration

**Backend** (.env):
```
API_PORT_8000_BASE=http://localhost:8000
API_PORT_9001_BASE=https://v2api.revival365ai.com:9001
USE_REAL_APIS=true
REQUEST_TIMEOUT=30
DATABASE_URL=postgresql://user:password@localhost/healthsync
```

### API Documentation

- **Swagger UI**: http://localhost:8000/docs
- **ReDoc**: http://localhost:8000/redoc
- **OpenAPI JSON**: http://localhost:8000/openapi.json

---

## 🧪 Testing APIs

### Using cURL

```bash
# Get patients
curl -X GET http://localhost:8000/patients \
  -H "Authorization: Bearer {token}"

# Create health metric
curl -X POST http://localhost:8000/v1/health/metrics/daily \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{
    "user_id": "U12345",
    "date": "2026-04-22",
    "metrics": { /* metrics */ }
  }'
```

### Using Postman

1. Import OpenAPI spec from `/docs` endpoint
2. Set up environment variables for token
3. Test endpoints with provided examples

### Using Frontend SDK

```typescript
import { apiFetch } from '@/services/apiClient';

// Get typed response
const data = await apiFetch<Patient[]>('/api/patients');

// Post with error handling
try {
  const result = await apiFetch<Note>('/api/notes', {
    method: 'POST',
    body: JSON.stringify(noteData)
  });
} catch (error) {
  if (error instanceof ApiCallError) {
    console.error(`API Error: ${error.apiError.message}`);
  }
}
```

---

## 📊 Key Metrics & Data Models

### Patient
- user_id, name, email, phone
- age, gender, height, weight
- medical conditions, allergies
- emergency contact

### Health Metrics
- Glucose readings (mg/dL)
- Heart rate (bpm)
- Blood pressure (systolic/diastolic)
- Sleep data (hours, quality)
- Steps, distance, calories
- SpO2, HRV, temperature

### Body Metrics
- Weight (kg)
- Height (cm)
- BMI
- Body fat percentage
- Waist, neck, hip circumference

### Medications
- Name, dosage, frequency
- Start date, status
- Prescriber, reason
- Side effects, interactions

### Protocol
- Baseline data
- Macronutrient targets
- Exercise recommendations
- Weekly progression
- Supplement optimization

---

## 🔄 Data Flow

### Patient Registration → Protocol Generation
1. User creates account (`POST /v1/users`)
2. User provides health data (questionnaire, body metrics)
3. System fetches lab reports and medical history
4. Baseline data validated
5. Protocol engine computes personalized protocol
6. Protocol saved to system
7. Weekly targets distributed

### Health Monitoring Flow
1. Device syncs data (`POST /v1/health/samples/upload`)
2. Metrics aggregated daily (`POST /v1/health/metrics/daily`)
3. Analysis computed (AGP, TIR, glucose variability)
4. Reports generated (`POST /v1/health/report/{user_id}/xml`)
5. Progress tracked and displayed

---

## ⚙️ Configuration & Deployment

### Environment Variables
See `API_DOCUMENTATION.md` for full list of configuration options.

### CORS Settings
- Development: localhost:3000, localhost:5173
- Production: healthsync.app

### Rate Limiting
- Recommended: 100 requests/minute per IP
- Implementation: Pending

### Caching
- Response caching: Enabled for GET requests
- TTL: 5-60 seconds depending on endpoint

---

## 📚 Additional Resources

### Within This Documentation
- **API_DOCUMENTATION.md** - Full API overview
- **API_ENDPOINTS_DETAILED.md** - Complete endpoint specifications

### External Resources
- [FastAPI Documentation](https://fastapi.tiangolo.com/)
- [React Documentation](https://react.dev/)
- [TypeScript Documentation](https://www.typescriptlang.org/)
- [PostgreSQL Documentation](https://www.postgresql.org/docs/)

---

## 🤝 Contributing

When updating APIs:

1. **Backend Changes**:
   - Update route definition
   - Update request/response models
   - Test with Swagger UI
   - Update documentation

2. **Frontend Changes**:
   - Create/update service method
   - Use `apiFetch<T>()` for type safety
   - Update error handling
   - Test in React component

3. **Documentation Changes**:
   - Update both documentation files
   - Include request/response examples
   - Note any breaking changes
   - Update API statistics

---

## 📞 Support & Contact

For questions about the API documentation:
- Review the detailed endpoint specifications
- Check example requests/responses
- Use Swagger UI for interactive testing
- Refer to error response codes and messages

---

## 📋 Document Metadata

| Property | Value |
|----------|-------|
| **Created** | April 22, 2026 |
| **Last Updated** | April 22, 2026 |
| **Version** | 1.0 |
| **Status** | Complete |
| **Total Endpoints** | 118 |
| **Backend Version** | FastAPI (Python) |
| **Frontend Version** | React 18+ (TypeScript) |

---

**End of Documentation**

For the most up-to-date API reference, visit http://localhost:8000/docs when the backend is running.
