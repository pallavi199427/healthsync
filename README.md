# HealthSync

A full-stack healthcare platform for chronic disease management, focused on diabetes and metabolic health. HealthSync combines real-time wearable data ingestion, AI-powered personalized protocol generation, meal analysis via computer vision, and integrated telehealth video calling.

## Developer Documentation

Start with [`docs/INDEX.md`](docs/INDEX.md) for the full developer documentation set:

- Architecture and service boundaries
- Codebase/module guide
- Active vs legacy code status
- API route map
- Local setup, operations, testing, and troubleshooting

---

## Architecture Overview

```
healthsync/
├── fastapi-backend/          # Main REST API (FastAPI, Python)
│   └── food_worker/          # Background meal analysis service (Python, polling-based)
├── frontend/                 # Staff/doctor SPA (React 19, TypeScript, Vite)
├── webrtc/signalling_server/ # WebRTC signaling + push notifications (Node.js)
├── _archive/legacy/          # Legacy code not used as current runtime
├── documents/                # Staff credential documents
├── run_compute.py            # Standalone compute trigger script (bypasses HTTP, targets patient 111)
└── seed_user_111.sql         # Test data seed (7 days of realistic patient data)
```

### Services & Ports

| Service | Port | Description |
|---|---|---|
| FastAPI backend | 8000 | Main REST API |
| React frontend | 5173 (dev) / 80 (prod via nginx) | Staff/doctor dashboard |
| WebRTC signaling | 8080 | Call initiation + push notifications |
| Redis | 6379 | In-process caching |

---

## Accessing the UI

**Production** (nginx on port 80):
```
http://localhost
```
or from another machine: `http://<server-ip>`

**Development** (Vite dev server):
```
http://localhost:5173
```

**API docs** (Swagger UI, dev only):
```
http://localhost:8000/docs
```

---

## Key Features

### Health Data Ingestion & Metrics
- Ingest raw sensor streams from wearables: CGM, heart rate, steps, sleep, blood pressure, SpO2, temperature
- Idempotent ingestion — duplicate timestamps are ignored
- `LocalEngine` computes daily aggregates asynchronously:
  - Glucose: mean, std dev, time-in-range (TIR), hypoglycemia events, ambulatory glucose profile (AGP)
  - Activity: steps, distance, active/basal calories
  - Cardiac: resting HR, HRV (RMSSD, entropy)
  - Sleep: duration, continuity, quality metrics
  - IPIS (Insulin-Producing Islet Scoring)

### Personalized Protocol Generation
1. Collects baseline: labs, body metrics, medications, lifestyle, questionnaire
2. Determines metabolic phase (intensive / moderate / maintenance) from HbA1c and body fat
3. Calculates macro targets:
   - Protein: 1.2–1.8 g/kg (insulin resistance adjusted)
   - Carbs: 50–130 g/day (HbA1c adjusted)
   - Fat: remaining calories with cardioprotective emphasis
4. Distributes macros across 3–5 meals aligned with patient wake time and activity schedule
5. Optimizes medication timing relative to meals
6. Recommends supplements based on baseline deficiencies
7. Tracks weekly progression and phase advancement

Protocol algorithms are data-driven — curves, formulas, policies, and target ranges are defined in swappable JSON files under `fastapi-backend/src/protocol_engines/relationships/`. The protocol engine runs inside the FastAPI backend, not as a separate service.

### AI-Powered Meal Analysis
- Patient uploads a meal photo via the app
- A background worker (`fastapi-backend/food_worker/`) polls the database every 30 seconds for pending meals
- Calls OpenAI Vision (GPT-4o-mini) and Google Gemini (gemini-2.5-flash) APIs
- Detects non-food images and cleans up S3 + DB automatically
- Extracts: calories, macros (protein/carbs/fat), fiber, sugar, and micronutrients
- Results are stored and surfaced in the dashboard against protocol macro targets

### Telehealth Video Calling
- Doctor initiates a call from the dashboard
- Patient receives a push notification: VoIP (APNs on iOS), FCM (Android), or Web Push (polling fallback)
- WebRTC peer connection established via the Node.js signaling server
- Supports in-call chat panel and call recording

### Staff Dashboard
- Patient list with lifecycle status (onboarded → protocol ready → active)
- Full patient detail view: glucose charts, AGP, HRV, sleep, activity, body metrics
- Protocol management: generate, score, and update treatment plans
- Medication tracking: prescribe, adjust, stop medications
- Clinical notes and patient history
- Blood test ordering and lab report review

---

## Tech Stack

**Backend**
- Python 3.10+, FastAPI, Uvicorn (4 workers in production)
- PostgreSQL with async connection pooling (psycopg3)
- Redis (port 6379)
- NumPy, SciPy, scikit-learn (metric computation)
- OpenAI API (GPT-4o-mini vision), Google Gemini 2.5 Flash (meal analysis)
- AWS S3 / Boto3 (food photo storage)
- JWT (HS256, 8-hour expiry) + bcrypt for auth

**Frontend**
- React 19, TypeScript, Vite
- D3.js (health metric charts)
- date-fns (date handling)
- WebSocket client for real-time signaling

**Infrastructure**
- Node.js / Express + `ws` (WebRTC signaling)
- NGINX reverse proxy (production, port 80)
- Stateless ASGI design — deployable on AWS Lambda or containers

---

## Getting Started

### Prerequisites
- Python 3.10+
- Node.js 18+
- PostgreSQL 12+
- Redis
- AWS account (S3 bucket for food photos)
- OpenAI API key
- Google Gemini API key

### Environment Variables

Create a `.env` file in `fastapi-backend/`:

```env
DATABASE_URL=postgresql+psycopg://user:password@localhost/healthsync
JWT_SECRET=your-secret-key
OPENAI_API_KEY=sk-...
GOOGLE_API_KEY=...
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
S3_BUCKET_NAME=healthsync-food-photos
AWS_REGION=ap-south-1
ENVIRONMENT=dev
CORS_ALLOW_ORIGINS=http://localhost:5173
COMPUTE_MODE_DEFAULT=local_blocking
COMPUTE_AWAIT_MS_DEFAULT=1500
```

### FastAPI Backend

```bash
cd fastapi-backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
uvicorn src.app:app --reload --port 8000
```

### Frontend

```bash
cd frontend
npm install
npm run dev    # runs on http://localhost:5173
```

### WebRTC Signaling Server

```bash
cd webrtc/signalling_server
npm install
node server.js    # runs on port 8080
```

### Food Worker

```bash
cd fastapi-backend
pip install -r requirements.txt
python -m food_worker.worker    # polls DB every 30 seconds
```

### Seed Test Data

```bash
psql $DATABASE_URL < seed_user_111.sql
```

---

## API Overview

### Health Metrics
| Method | Path | Description |
|---|---|---|
| POST | `/v1/health/samples/upload` | Ingest raw wearable sensor data |
| GET | `/v1/health/metrics/daily` | Fetch computed daily metrics |
| GET | `/v1/health/users/{id}/glucose` | Glucose readings |
| GET | `/v1/health/users/{id}/agp` | Ambulatory Glucose Profile |
| GET | `/v1/health/users/{id}/hrv` | Heart rate variability |
| GET | `/v1/health/users/{id}/steps` | Activity data |

### Nutrition
| Method | Path | Description |
|---|---|---|
| POST | `/v1/nutrition/meals` | Log a meal (triggers AI analysis) |
| POST | `/v1/nutrition/meals/upload` | Upload a food photo |

### Protocol
| Method | Path | Description |
|---|---|---|
| POST | `/protocol/generate_complete` | Generate a complete treatment protocol |
| POST | `/compute_now` | Compute current metabolic state |
| POST | `/score` | Score protocol against targets |
| POST | `/protocol/preview_params` | Preview protocol parameters without saving |
| POST | `/protocol/analyze_supplements` | Supplement recommendations |

### Patient Dashboard
| Method | Path | Description |
|---|---|---|
| GET | `/api/patients` | List all patients |
| GET | `/api/patients/{id}` | Patient detail |
| GET | `/api/patients/{id}/reports` | Patient lab reports |
| POST | `/api/patients/{id}/protocol/save` | Save protocol |

### Devices & Metrics
| Method | Path | Description |
|---|---|---|
| GET/POST | `/v1/devices` | Device registration |
| GET/POST | `/v1/body-metrics` | Body composition tracking |
| GET/POST | `/v1/lifestyle-info` | Lifestyle baseline |
| GET/POST | `/v1/questionnaire` | Patient questionnaire |
| GET/POST | `/v1/lifecycle` | Lifecycle stage |

### Staff & Auth
| Method | Path | Description |
|---|---|---|
| POST | `/v1/staff/signup` | Doctor registration |
| POST | `/v1/staff/login` | Doctor login (returns JWT) |
| GET | `/v1/users/{id}` | Patient profile |

### Storage & Config
| Method | Path | Description |
|---|---|---|
| POST | `/v1/s3/upload` | Upload file to S3 |
| GET | `/v1/s3/download-url` | Get signed download URL |
| GET | `/v1/config/video-call-url` | Video call configuration |
| GET | `/healthz` | Health check |

Full API documentation is available at `http://localhost:8000/docs` when running locally.

---

## Authentication

All protected endpoints require a JWT in the `Authorization` header:

```
Authorization: Bearer <token>
```

- Algorithm: HS256
- Expiry: 8 hours
- Obtain a token via `POST /v1/staff/login`

Patient-scoped endpoints additionally require an `X-User-ID` header.

---

## Deployment

See [frontend/DEPLOYMENT_GUIDE.md](frontend/DEPLOYMENT_GUIDE.md) for production deployment instructions including NGINX configuration and environment setup.

In production, NGINX (port 80) proxies:
- `/v1/*` → FastAPI backend (port 8000)
- `/api/*` → FastAPI backend (port 8000)
- `/protocol/*` → FastAPI backend (port 8000)
- `/compute_now`, `/score` → FastAPI backend (port 8000)
- `/signaling/` → WebRTC signaling server (port 8080, WebSocket upgrade)
- `/` → Serves built React app from `frontend/dist/`

---

## Additional Documentation

- [Protocol Algorithms Reference](_archive/legacy/protocol/CLINICAL_ALGORITHMS_REFERENCE.md) — Legacy metabolic math and scoring reference
- [Metabolic Twin Documentation](_archive/legacy/protocol/metabolic_twin_documentation.md) — Legacy personalized biochemical modeling concept
- [Supplement & Medication Logic](_archive/legacy/protocol/SUPPLEMENT_MEDICATION_FEATURE.md) — Legacy drug/supplement recommendation reference
- [Protocol Quick Start](_archive/legacy/protocol/QUICK_START.md) — Legacy standalone protocol engine guide
- [WebRTC Signaling Setup](webrtc/signalling_server/README.md) — Push notifications and call flow
- [Frontend Architecture](frontend/ReadMe.md) — Component structure and service layer
