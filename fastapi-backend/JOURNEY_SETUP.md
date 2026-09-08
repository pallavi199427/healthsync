# Journey Milestones Setup

## What Was Created

### 1. Database Migration
**File**: `migrations/002_journey_milestones.sql`

Creates the `journey_milestones` table with:
- **Per-user tracking**: Each user has 8 default milestones
- **Status tracking**: LOCKED → ACTION_REQUIRED → IN_PROGRESS → COMPLETED
- **Metadata storage**: JSONB field for diagnostic/logistics/appointment details
- **Automatic seeding**: Trigger creates 8 default milestones when user_plan is created

**Columns**:
- `user_id` - FK to users
- `user_plan_id` - FK to user_plans
- `milestone_key` - unique identifier per user ('plan_subscribed', 'medical_diagnostic', etc.)
- `status` - LOCKED, ACTION_REQUIRED, IN_PROGRESS, COMPLETED
- `meta` - JSONB for type-specific data (diagnostic, logistics, appointment metadata)
- `unlocked_at`, `action_taken_at`, `completed_at` - lifecycle timestamps

### 2. Pydantic Schemas
**File**: `src/schemas/journey.py`

Models:
- `JourneyMilestone` - Full milestone with all fields
- `JourneyMilestoneUpdate` - Partial update (status, meta, timestamps)
- `JourneyPayload` - Complete journey response for user

### 3. Repository Layer
**File**: `src/repositories/journey.py`

Database access methods:
- `get_user_journey()` - All milestones for a user
- `get_milestone_by_key()` - Specific milestone
- `get_current_milestone()` - First non-completed milestone
- `update_milestone_status()` - Change status + metadata
- `unlock_milestone()` - LOCKED → ACTION_REQUIRED
- `complete_milestone()` - → COMPLETED
- `get_milestone_progress()` - Summary (completed/total/percentage)

### 4. Route Handlers
**File**: `src/routes/journey.py`

Endpoints:
- `GET /api/v1/users/{user_id}/journey` - Full journey payload
- `GET /api/v1/users/{user_id}/journey/current` - Current/active milestone
- `GET /api/v1/users/{user_id}/journey/progress` - Progress summary
- `PATCH /api/v1/users/{user_id}/journey/{milestone_key}` - Update status/metadata
- `POST /api/v1/users/{user_id}/journey/{milestone_key}/unlock` - Unlock milestone
- `POST /api/v1/users/{user_id}/journey/{milestone_key}/complete` - Mark complete

### 5. App Registration
**File**: `src/app.py` (updated)

Added import and router registration for journey routes.

---

## How to Use

### 1. Run the Migration
```bash
cd /opt/healthsync/fastapi-backend
# Execute against your PostgreSQL database
psql -U healthsync_user -d healthsync_db -f migrations/002_journey_milestones.sql
```

### 2. Update Medical Test Status
When a blood test completes, update the milestone:

```python
# In your diagnostics/lab completion webhook
await JourneyRepository.update_milestone_status(
    conn,
    user_id=123,
    milestone_key='medical_diagnostic',
    status='COMPLETED',
    meta={
        'diagnostic': {
            'status': 'ready',
            'reportUrl': 'https://...',
            'labName': 'Thyrocare'
        }
    }
)
```

### 3. Get User's Journey
```python
GET /api/v1/users/123/journey

Response:
{
  "currentMilestoneId": "medical_diagnostic",
  "milestones": [
    {
      "id": 1,
      "user_id": 123,
      "milestone_key": "plan_subscribed",
      "title": "Plan Subscribed",
      "status": "COMPLETED",
      "completed_at": "2024-04-22T10:30:00Z",
      ...
    },
    {
      "id": 2,
      "user_id": 123,
      "milestone_key": "welcome_call",
      "status": "IN_PROGRESS",
      "action_taken_at": "2024-04-23T08:15:00Z",
      ...
    },
    {
      "id": 3,
      "user_id": 123,
      "milestone_key": "medical_diagnostic",
      "status": "ACTION_REQUIRED",
      "meta": {
        "diagnostic": {
          "status": "scheduled",
          "appointmentTs": 1713958200000,
          "labName": "Thyrocare"
        }
      },
      ...
    }
  ],
  "programName": "Revival 360 Reversal Program"
}
```

### 4. Track Progress
```python
GET /api/v1/users/123/journey/progress

Response:
{
  "total": 8,
  "completed": 2,
  "percentage": 25.0
}
```

---

## Milestone Status Flow

```
LOCKED
  ↓ (User action / Backend event)
ACTION_REQUIRED
  ↓ (User takes action)
IN_PROGRESS
  ↓ (Task completes)
COMPLETED
```

## Default 8 Milestones

1. **plan_subscribed** (subscription) - Plan Subscribed
2. **welcome_call** (call) - Welcome Call
3. **medical_diagnostic** (diagnostic) - Medical Diagnostics
4. **logistics** (logistics) - Hardware Logistics
5. **pairing** (pairing) - Device Integration
6. **assessment** (assessment) - Bio-Assessment
7. **consultation** (consultation) - Care Team Consultations
8. **protocol** (protocol) - Protocol Active

---

## Integration Points

### When Medical Test is Booked
```python
# In blood_tests → status='order_placed'
await JourneyRepository.unlock_milestone(conn, user_id, 'medical_diagnostic')
# Changes: LOCKED → ACTION_REQUIRED
```

### When Medical Test Sample is Collected
```python
# In blood_tests → status='collected'
await JourneyRepository.update_milestone_status(
    conn, user_id, 'medical_diagnostic',
    status='IN_PROGRESS',
    meta={'diagnostic': {'status': 'pending_results'}}
)
```

### When Lab Results are Ready
```python
# In lab_reports → status='ready'
await JourneyRepository.complete_milestone(conn, user_id, 'medical_diagnostic')
# Changes: IN_PROGRESS → COMPLETED, sets completed_at
```

---

## Key Design Decisions

1. **One journey per user** - Not per plan, ensures user sees consistent progress
2. **JSONB metadata** - Flexible storage for different milestone types
3. **Automatic seeding** - Trigger on user_plan creation ensures new users always have milestones
4. **Timestamp tracking** - unlocked_at, action_taken_at, completed_at enable analytics
5. **Unique constraint** - (user_id, milestone_key) prevents duplicates
