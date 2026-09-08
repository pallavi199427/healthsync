# HealthSync API Endpoints - Detailed Specifications

**Complete API Reference with Input/Output Examples**

---

## Table of Contents
1. [User Management](#1-user-management)
2. [Health Metrics](#2-health-metrics)
3. [Body Metrics](#3-body-metrics)
4. [Device Management](#4-device-management)
5. [Nutrition](#5-nutrition)
6. [Questionnaire & Medications](#6-questionnaire--medications)
7. [Patient Dashboard](#7-patient-dashboard)
8. [Lifestyle](#8-lifestyle)
9. [Lifecycle](#9-lifecycle)
10. [Payments](#10-payments)
11. [Protocol Generation](#11-protocol-generation)
12. [S3 Storage](#12-s3-storage)
13. [Staff Authentication](#13-staff-authentication)
14. [Configuration](#14-configuration)

---

# 1. USER MANAGEMENT

## 1.1 Create User

**Endpoint**: `POST /v1/users`

**Description**: Create a new patient user account

**Request Headers**:
```
Content-Type: application/json
Authorization: Bearer {token} (optional for registration)
```

**Request Body**:
```json
{
  "username": "john_doe",
  "email": "john.doe@example.com",
  "password": "securePassword123!",
  "full_name": "John Doe",
  "age": 45,
  "gender": "male",
  "phone": "+1-555-123-4567"
}
```

**Success Response** (201 Created):
```json
{
  "user_id": "U12345",
  "username": "john_doe",
  "email": "john.doe@example.com",
  "full_name": "John Doe",
  "created_at": "2026-04-22T10:30:45Z",
  "status": "active"
}
```

**Error Response** (400):
```json
{
  "error": "validation_error",
  "message": "Email already exists",
  "details": {
    "field": "email"
  }
}
```

---

## 1.2 Update User Profile

**Endpoint**: `POST /v1/users/profile`

**Description**: Update user profile information

**Request Body**:
```json
{
  "user_id": "U12345",
  "phone": "+1-555-987-6543",
  "address": "123 Main St, City, State 12345",
  "emergency_contact": "555-5555",
  "profile_picture_url": "https://s3.amazonaws.com/..."
}
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "phone": "+1-555-987-6543",
  "address": "123 Main St, City, State 12345",
  "emergency_contact": "555-5555",
  "updated_at": "2026-04-22T11:00:00Z"
}
```

---

## 1.3 Update Call Token

**Endpoint**: `PATCH /v1/users/call-token`

**Description**: Update video call token for user

**Request Body**:
```json
{
  "user_id": "U12345",
  "call_token": "twilio_token_or_jitsi_token",
  "token_expires_at": "2026-04-23T10:30:00Z"
}
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "call_token": "token_updated",
  "token_valid_until": "2026-04-23T10:30:00Z"
}
```

---

## 1.4 Fetch Tracked Users

**Endpoint**: `GET /v1/users/fetchtrackedusers`

**Description**: Get list of users being tracked by current staff member

**Request Headers**:
```
Authorization: Bearer {staff_token}
```

**Query Parameters**: (optional)
```
?status=active&limit=50&offset=0
```

**Success Response** (200):
```json
{
  "success": true,
  "data": {
    "tracked_users": [
      {
        "user_id": "U12345",
        "name": "John Doe",
        "email": "john.doe@example.com",
        "age": 45,
        "status": "active",
        "last_active": "2026-04-22T09:30:00Z",
        "protocol_status": "generated",
        "next_review": "2026-04-29"
      },
      {
        "user_id": "U12346",
        "name": "Jane Smith",
        "email": "jane.smith@example.com",
        "age": 38,
        "status": "active",
        "last_active": "2026-04-22T08:15:00Z",
        "protocol_status": "pending",
        "next_review": "2026-04-25"
      }
    ],
    "total": 2,
    "limit": 50,
    "offset": 0
  }
}
```

---

## 1.5 Update User Targets

**Endpoint**: `PATCH /v1/users/{user_id}/targets`

**Description**: Update health targets for a user

**Request Body**:
```json
{
  "glucose_target_min": 80,
  "glucose_target_max": 150,
  "hba1c_target": 7.0,
  "weight_target_kg": 75,
  "steps_target": 10000,
  "sleep_target_hours": 8,
  "water_intake_ml": 2000
}
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "targets": {
    "glucose_target_min": 80,
    "glucose_target_max": 150,
    "hba1c_target": 7.0,
    "weight_target_kg": 75,
    "steps_target": 10000,
    "sleep_target_hours": 8,
    "water_intake_ml": 2000
  },
  "updated_at": "2026-04-22T11:30:00Z"
}
```

---

## 1.6 Get User Targets

**Endpoint**: `GET /v1/users/{user_id}/targets`

**Description**: Retrieve current health targets for a user

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "targets": {
    "glucose_target_min": 80,
    "glucose_target_max": 150,
    "hba1c_target": 7.0,
    "weight_target_kg": 75,
    "steps_target": 10000,
    "sleep_target_hours": 8,
    "water_intake_ml": 2000
  }
}
```

---

# 2. HEALTH METRICS

## 2.1 Upload Health Samples

**Endpoint**: `POST /v1/health/samples/upload`

**Description**: Bulk upload health data samples from wearables/devices

**Request Body**:
```json
{
  "user_id": "U12345",
  "device_id": "DEVICE_001",
  "device_type": "fitness_band",
  "samples": [
    {
      "type": "glucose",
      "value": 145,
      "unit": "mg/dL",
      "timestamp": "2026-04-22T10:30:00Z"
    },
    {
      "type": "heart_rate",
      "value": 72,
      "unit": "bpm",
      "timestamp": "2026-04-22T10:30:00Z"
    },
    {
      "type": "steps",
      "value": 5200,
      "unit": "count",
      "timestamp": "2026-04-22T10:30:00Z"
    },
    {
      "type": "sleep",
      "value": 7.5,
      "unit": "hours",
      "timestamp": "2026-04-22T10:30:00Z"
    }
  ]
}
```

**Success Response** (201):
```json
{
  "success": true,
  "user_id": "U12345",
  "samples_uploaded": 4,
  "failed": 0,
  "timestamp": "2026-04-22T10:35:00Z"
}
```

---

## 2.2 Get Daily Metrics

**Endpoint**: `GET /v1/health/metrics/daily`

**Description**: Retrieve aggregated daily health metrics for a user

**Query Parameters**:
```
?user_id=U12345&date=2026-04-22
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "date": "2026-04-22",
  "metrics": {
    "glucose": {
      "avg": 135,
      "min": 95,
      "max": 180,
      "samples": 12
    },
    "heart_rate": {
      "avg": 72,
      "min": 58,
      "max": 95,
      "samples": 24
    },
    "steps": 8500,
    "sleep_hours": 7.5,
    "calories_burned": 2100,
    "distance_km": 6.2,
    "blood_pressure": {
      "systolic": 120,
      "diastolic": 80
    },
    "spo2": 98,
    "temperature_c": 36.8
  }
}
```

---

## 2.3 Create Daily Metrics

**Endpoint**: `POST /v1/health/metrics/daily`

**Description**: Manually create/update daily metrics

**Request Body**:
```json
{
  "user_id": "U12345",
  "date": "2026-04-22",
  "metrics": {
    "glucose_avg": 135,
    "heart_rate_avg": 72,
    "steps": 8500,
    "sleep_hours": 7.5,
    "calories_burned": 2100,
    "distance_km": 6.2,
    "blood_pressure_systolic": 120,
    "blood_pressure_diastolic": 80,
    "spo2": 98,
    "temperature_c": 36.8,
    "exercise_minutes": 45
  }
}
```

**Success Response** (201):
```json
{
  "user_id": "U12345",
  "date": "2026-04-22",
  "created": true,
  "metrics_recorded": 11
}
```

---

## 2.4 Compute Health Metrics

**Endpoint**: `POST /v1/health/compute`

**Description**: Trigger computation of derived health metrics

**Request Body**:
```json
{
  "user_id": "U12345",
  "date_from": "2026-04-01",
  "date_to": "2026-04-22",
  "metrics_to_compute": [
    "agp",
    "tir",
    "glucose_variability",
    "trend_analysis"
  ]
}
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "computation_id": "COMP_12345",
  "status": "completed",
  "computed_metrics": {
    "agp": { /* AGP data */ },
    "tir": {
      "percentage": 65.5,
      "minutes": 942
    },
    "glucose_variability": 28.4,
    "trend_analysis": "improving"
  }
}
```

---

## 2.5 Get User Glucose Data

**Endpoint**: `GET /v1/health/users/{user_id}/glucose`

**Description**: Get glucose readings for a user

**Query Parameters**:
```
?date_from=2026-04-01&date_to=2026-04-22&limit=100
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "glucose_readings": [
    {
      "timestamp": "2026-04-22T10:30:00Z",
      "value": 145,
      "unit": "mg/dL",
      "source": "cgm_device"
    },
    {
      "timestamp": "2026-04-22T11:15:00Z",
      "value": 138,
      "unit": "mg/dL",
      "source": "cgm_device"
    }
  ],
  "statistics": {
    "average": 135,
    "min": 95,
    "max": 180,
    "std_dev": 28.4,
    "count": 288
  },
  "date_range": {
    "from": "2026-04-01",
    "to": "2026-04-22"
  }
}
```

---

## 2.6 Get AGP (Ambulatory Glucose Profile)

**Endpoint**: `GET /v1/health/users/{user_id}/agp`

**Description**: Get AGP report data for glucose analysis

**Query Parameters**:
```
?date_from=2026-03-22&date_to=2026-04-22
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "date_range": {
    "from": "2026-03-22",
    "to": "2026-04-22"
  },
  "agp": {
    "median": 135,
    "quartile_10": 95,
    "quartile_25": 110,
    "quartile_75": 160,
    "quartile_90": 185,
    "days_analyzed": 30
  },
  "zones": {
    "critical_low": 2.5,
    "low": 5.0,
    "target": 65.5,
    "high": 22.0,
    "critical_high": 5.0
  },
  "hypoglycemia_events": 3,
  "hyperglycemia_events": 15
}
```

---

## 2.7 Get Glucose Metrics

**Endpoint**: `GET /v1/health/users/{user_id}/glucose-metrics`

**Description**: Get comprehensive glucose analysis metrics

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "glucose_metrics": {
    "mean_glucose": 135,
    "median_glucose": 130,
    "std_dev": 28.4,
    "cv": 21.0,
    "min_glucose": 75,
    "max_glucose": 210,
    "tir": 65.5,
    "tie": 28.0,
    "tih": 6.5,
    "readings_per_day": 9.6
  }
}
```

---

## 2.8 Get Heart Rate Data

**Endpoint**: `GET /v1/health/users/{user_id}/heart-rate`

**Description**: Get heart rate readings for user

**Query Parameters**:
```
?date=2026-04-22&format=hourly
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "date": "2026-04-22",
  "heart_rate_data": [
    {
      "hour": 0,
      "values": [62, 61, 63, 65, 62],
      "average": 62.6,
      "min": 61,
      "max": 65
    }
  ],
  "daily_stats": {
    "average": 72,
    "min": 55,
    "max": 98,
    "resting_hr": 58
  }
}
```

---

## 2.9 Get HRV (Heart Rate Variability)

**Endpoint**: `GET /v1/health/users/{user_id}/hrv`

**Description**: Get heart rate variability metrics

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "hrv_metrics": {
    "rmssd_ms": 45.2,
    "sdnn_ms": 78.5,
    "pnn50": 22.5,
    "status": "good",
    "trend": "improving"
  },
  "daily_trends": [
    {
      "date": "2026-04-22",
      "rmssd": 45.2,
      "quality": "good"
    }
  ]
}
```

---

## 2.10 Get SpO2 Data

**Endpoint**: `GET /v1/health/users/{user_id}/spo2`

**Description**: Get oxygen saturation readings

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "spo2_readings": [
    {
      "timestamp": "2026-04-22T10:30:00Z",
      "value": 98,
      "unit": "%"
    }
  ],
  "statistics": {
    "average": 97.5,
    "min": 95,
    "max": 99
  }
}
```

---

## 2.11 Get Other Vital Signs

**Endpoints**:
- `GET /v1/health/users/{user_id}/respiratory-rate`
- `GET /v1/health/users/{user_id}/blood-pressure`
- `GET /v1/health/users/{user_id}/temperature`

**Similar response structure** to above with relevant vital sign data

---

## 2.12 Get Steps Data

**Endpoint**: `GET /v1/health/users/{user_id}/steps`

**Description**: Get daily step count data

**Query Parameters**:
```
?date_from=2026-04-01&date_to=2026-04-22
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "steps_data": [
    {
      "date": "2026-04-22",
      "steps": 8500,
      "goal": 10000,
      "achievement_percent": 85,
      "calories_burned": 425
    }
  ],
  "summary": {
    "average_steps": 7850,
    "total_steps": 235500,
    "goal_achievement_rate": 78.5,
    "days_tracked": 30
  }
}
```

---

## 2.13 Get Energy/Calories

**Endpoint**: `GET /v1/health/users/{user_id}/energy`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "energy_data": [
    {
      "date": "2026-04-22",
      "calories_burned": 2100,
      "exercise_calories": 350,
      "bmr_calories": 1750,
      "net_deficit": 500
    }
  ]
}
```

---

## 2.14 Get Distance Data

**Endpoint**: `GET /v1/health/users/{user_id}/distance`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "distance_data": [
    {
      "date": "2026-04-22",
      "distance_km": 6.2,
      "distance_miles": 3.85,
      "source": "gps_tracking"
    }
  ]
}
```

---

## 2.15 Get Sleep Data

**Endpoint**: `GET /v1/health/users/{user_id}/sleep`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "sleep_data": [
    {
      "date": "2026-04-21",
      "total_sleep_hours": 7.5,
      "deep_sleep_minutes": 90,
      "light_sleep_minutes": 270,
      "rem_sleep_minutes": 120,
      "sleep_efficiency": 87.5,
      "wake_ups": 2
    }
  ]
}
```

---

## 2.16 Get Progress Data

**Endpoint**: `GET /v1/health/users/{user_id}/progress`

**Description**: Get overall health progress metrics

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "progress": {
    "baseline_weight_kg": 85,
    "current_weight_kg": 80,
    "weight_loss_kg": 5,
    "baseline_hba1c": 8.5,
    "current_hba1c": 7.2,
    "hba1c_improvement": 1.3,
    "protocol_adherence": 85,
    "days_on_protocol": 45,
    "health_score": 75
  }
}
```

---

## 2.17 Generate XML Report

**Endpoint**: `POST /v1/health/report/{user_id}/xml`

**Description**: Generate XML format health report

**Request Body**:
```json
{
  "date_from": "2026-04-01",
  "date_to": "2026-04-22",
  "include_sections": [
    "summary",
    "glucose_analysis",
    "medications",
    "lifestyle",
    "recommendations"
  ]
}
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "file_url": "https://s3.amazonaws.com/.../report_U12345_2026-04-22.xml",
  "format": "xml",
  "generated_at": "2026-04-22T12:00:00Z"
}
```

---

## 2.18 Batch Glucose Query

**Endpoint**: `GET /v1/health/users/batch/glucose`

**Description**: Get glucose data for multiple users efficiently

**Query Parameters**:
```
?user_ids=U12345,U12346,U12347&date=2026-04-22
```

**Success Response** (200):
```json
{
  "data": [
    {
      "user_id": "U12345",
      "glucose_avg": 135,
      "glucose_min": 95,
      "glucose_max": 180,
      "tir": 65.5
    },
    {
      "user_id": "U12346",
      "glucose_avg": 145,
      "glucose_min": 100,
      "glucose_max": 200,
      "tir": 58.0
    }
  ]
}
```

---

# 3. BODY METRICS

## 3.1 Create Body Metric

**Endpoint**: `POST /v1/body-metrics/{user_id}`

**Description**: Add body measurement data

**Request Body**:
```json
{
  "weight_kg": 80,
  "height_cm": 175,
  "waist_cm": 90,
  "neck_cm": 38,
  "hip_cm": 100,
  "body_fat_percent": 22.5,
  "body_fat_method": "navy_method",
  "measurement_date": "2026-04-22"
}
```

**Success Response** (201):
```json
{
  "metric_id": "BM_12345",
  "user_id": "U12345",
  "weight_kg": 80,
  "bmi": 26.1,
  "body_fat_percent": 22.5,
  "created_at": "2026-04-22T10:30:00Z"
}
```

---

## 3.2 Get All Body Metrics

**Endpoint**: `GET /v1/body-metrics/{user_id}`

**Description**: Retrieve all body metrics for a user

**Query Parameters**:
```
?limit=50&offset=0&sort_by=date_desc
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "metrics": [
    {
      "metric_id": "BM_12345",
      "weight_kg": 80,
      "height_cm": 175,
      "bmi": 26.1,
      "body_fat_percent": 22.5,
      "waist_cm": 90,
      "created_at": "2026-04-22T10:30:00Z"
    }
  ],
  "total": 12
}
```

---

## 3.3 Get Latest Body Metric

**Endpoint**: `GET /v1/body-metrics/{user_id}/latest`

**Success Response** (200):
```json
{
  "metric_id": "BM_12345",
  "user_id": "U12345",
  "weight_kg": 80,
  "height_cm": 175,
  "bmi": 26.1,
  "body_fat_percent": 22.5,
  "body_fat_method": "navy_method",
  "created_at": "2026-04-22T10:30:00Z"
}
```

---

## 3.4 Update Body Metric

**Endpoint**: `PUT /v1/body-metrics/{user_id}/{metric_id}`

**Description**: Update existing body metric

**Request Body**:
```json
{
  "weight_kg": 79.5,
  "waist_cm": 89,
  "body_fat_percent": 22.0
}
```

**Success Response** (200):
```json
{
  "metric_id": "BM_12345",
  "updated": true,
  "updated_at": "2026-04-22T11:00:00Z"
}
```

---

## 3.5 Delete Body Metric

**Endpoint**: `DELETE /v1/body-metrics/{user_id}/{metric_id}`

**Success Response** (204):
No content

---

# 4. DEVICE MANAGEMENT

## 4.1 Register Device

**Endpoint**: `POST /v1/devices`

**Description**: Register a new wearable device

**Request Body**:
```json
{
  "user_id": "U12345",
  "device_type": "fitness_band",
  "device_name": "Fitbit Charge 5",
  "device_serial": "FB123456789",
  "manufacturer": "Fitbit",
  "model": "Charge5",
  "firmware_version": "1.2.3"
}
```

**Success Response** (201):
```json
{
  "device_id": "DEV_12345",
  "user_id": "U12345",
  "device_type": "fitness_band",
  "pairing_status": "paired",
  "last_sync": "2026-04-22T10:30:00Z"
}
```

---

## 4.2 Update Device Battery

**Endpoint**: `POST /v1/devices/fitness_bands/{bandSerial}/battery`

**Description**: Update fitness band battery status

**Request Body**:
```json
{
  "battery_percent": 85,
  "charging_status": "charging",
  "timestamp": "2026-04-22T10:30:00Z"
}
```

**Success Response** (200):
```json
{
  "device_serial": "FB123456789",
  "battery_percent": 85,
  "charging_status": "charging",
  "updated_at": "2026-04-22T10:30:00Z"
}
```

---

## 4.3 Get Device History

**Endpoint**: `GET /v1/devices/history`

**Description**: Get all device activity and sync history

**Query Parameters**:
```
?user_id=U12345&limit=50&sort_by=timestamp_desc
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "device_history": [
    {
      "device_id": "DEV_12345",
      "device_name": "Fitbit Charge 5",
      "action": "sync_data",
      "timestamp": "2026-04-22T10:30:00Z",
      "status": "success",
      "records_synced": 125
    },
    {
      "device_id": "DEV_12345",
      "device_name": "Fitbit Charge 5",
      "action": "battery_update",
      "timestamp": "2026-04-22T10:25:00Z",
      "battery_percent": 85
    }
  ]
}
```

---

# 5. NUTRITION

## 5.1 Create Meal Entry

**Endpoint**: `POST /v1/nutrition/meals`

**Description**: Log a meal entry

**Request Body**:
```json
{
  "user_id": "U12345",
  "meal_type": "breakfast",
  "meal_name": "Oatmeal with berries and almond butter",
  "meal_time": "2026-04-22T08:00:00Z",
  "description": "1 cup oatmeal, 1/2 cup blueberries, 2 tbsp almond butter",
  "photos": ["https://s3.amazonaws.com/.../meal_1.jpg"],
  "estimated_calories": 450,
  "ingredients": [
    {
      "name": "oatmeal",
      "quantity": 1,
      "unit": "cup"
    }
  ]
}
```

**Success Response** (201):
```json
{
  "meal_id": "M_12345",
  "user_id": "U12345",
  "meal_type": "breakfast",
  "meal_time": "2026-04-22T08:00:00Z",
  "estimated_calories": 450,
  "created_at": "2026-04-22T08:05:00Z"
}
```

---

## 5.2 Add Nutrients to Meal

**Endpoint**: `POST /v1/nutrition/meals/{mealId}/nutrients`

**Description**: Add detailed nutrient information to a meal

**Request Body**:
```json
{
  "calories": 450,
  "carbs_g": 65,
  "protein_g": 15,
  "fat_g": 12,
  "fiber_g": 8,
  "sugar_g": 18,
  "sodium_mg": 200,
  "calcium_mg": 400,
  "iron_mg": 3.5
}
```

**Success Response** (200):
```json
{
  "meal_id": "M_12345",
  "nutrients": {
    "calories": 450,
    "carbs_g": 65,
    "protein_g": 15,
    "fat_g": 12,
    "fiber_g": 8,
    "sugar_g": 18
  },
  "updated_at": "2026-04-22T08:10:00Z"
}
```

---

## 5.3 Upload Meal

**Endpoint**: `POST /v1/nutrition/meals/upload`

**Description**: Upload meal photo for AI analysis

**Request Form Data**:
```
user_id: U12345
meal_type: lunch
meal_time: 2026-04-22T12:00:00Z
file: [binary image data]
```

**Success Response** (201):
```json
{
  "meal_id": "M_12346",
  "user_id": "U12345",
  "image_url": "https://s3.amazonaws.com/.../meal_upload_1.jpg",
  "ai_analysis": {
    "detected_items": [
      {
        "item": "grilled chicken",
        "quantity_estimate": "150g",
        "calories_estimate": 250
      },
      {
        "item": "brown rice",
        "quantity_estimate": "1 cup",
        "calories_estimate": 215
      }
    ],
    "total_calories_estimate": 465
  }
}
```

---

## 5.4 Get Meals

**Endpoint**: `GET /v1/nutrition/meals`

**Query Parameters**:
```
?user_id=U12345&date=2026-04-22&meal_type=lunch
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "date": "2026-04-22",
  "meals": [
    {
      "meal_id": "M_12345",
      "meal_type": "breakfast",
      "meal_time": "2026-04-22T08:00:00Z",
      "calories": 450,
      "carbs_g": 65,
      "protein_g": 15,
      "fat_g": 12
    },
    {
      "meal_id": "M_12346",
      "meal_type": "lunch",
      "meal_time": "2026-04-22T12:30:00Z",
      "calories": 625,
      "carbs_g": 75,
      "protein_g": 35,
      "fat_g": 20
    }
  ],
  "daily_totals": {
    "calories": 1075,
    "carbs_g": 140,
    "protein_g": 50,
    "fat_g": 32
  }
}
```

---

## 5.5 Get Food IQ

**Endpoint**: `GET /v1/nutrition/users/{user_id}/food-iq`

**Description**: Get nutritional intelligence and recommendations for user

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "food_iq_score": 78,
  "analysis": {
    "macro_balance": "good",
    "micronutrient_gaps": ["Vitamin D", "Iron"],
    "average_daily_calories": 1800,
    "calorie_target": 1750,
    "adherence_rate": 82
  },
  "recommendations": [
    "Increase iron-rich foods like spinach and lean red meat",
    "Add more whole grains for fiber"
  ]
}
```

---

# 6. QUESTIONNAIRE & MEDICATIONS

## 6.1 Sync Questionnaire Responses

**Endpoint**: `POST /v1/questionnaire/{user_id}/sync`

**Description**: Sync questionnaire responses from app to server

**Request Body**:
```json
{
  "responses": [
    {
      "question_id": "Q_001",
      "question": "Do you have a family history of diabetes?",
      "answer": "yes",
      "timestamp": "2026-04-22T10:30:00Z"
    },
    {
      "question_id": "Q_002",
      "question": "What is your typical sleep time?",
      "answer": "23:00",
      "timestamp": "2026-04-22T10:30:00Z"
    }
  ],
  "sync_timestamp": "2026-04-22T10:35:00Z"
}
```

**Success Response** (200):
```json
{
  "success": true,
  "user_id": "U12345",
  "responses_synced": 2,
  "sync_id": "SYNC_12345",
  "timestamp": "2026-04-22T10:35:00Z"
}
```

**Response Model**: `SyncResponse`

---

## 6.2 Sync Medications

**Endpoint**: `POST /v1/questionnaire/{user_id}/medications/sync`

**Request Body**:
```json
{
  "medications": [
    {
      "name": "Metformin",
      "dosage": "500mg",
      "frequency": "twice daily",
      "start_date": "2026-01-15",
      "is_active": true
    }
  ]
}
```

**Success Response** (200):
```json
{
  "success": true,
  "user_id": "U12345",
  "medications_synced": 1
}
```

---

## 6.3 Get Questionnaire Responses

**Endpoint**: `GET /v1/questionnaire/{user_id}`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "responses": [
    {
      "question_id": "Q_001",
      "question": "Do you have a family history of diabetes?",
      "answer": "yes",
      "answer_date": "2026-04-22"
    }
  ]
}
```

**Response Model**: `QuestionnaireResponse`

---

## 6.4 Get Medications

**Endpoint**: `GET /v1/questionnaire/{user_id}/medications`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "medications": [
    {
      "medication_id": "MED_12345",
      "name": "Metformin",
      "dosage": "500mg",
      "frequency": "twice daily",
      "start_date": "2026-01-15",
      "is_active": true,
      "side_effects": ["occasional nausea"]
    }
  ]
}
```

**Response Model**: `MedicationsResponse`

---

## 6.5 Create Medication

**Endpoint**: `POST /v1/questionnaire/{user_id}/medications`

**Request Body**:
```json
{
  "name": "Lisinopril",
  "dosage": "10mg",
  "frequency": "once daily",
  "reason": "Blood pressure management",
  "start_date": "2026-04-20",
  "prescriber": "Dr. Smith",
  "side_effects": [],
  "interactions": []
}
```

**Success Response** (201):
```json
{
  "medication_id": "MED_12346",
  "user_id": "U12345",
  "name": "Lisinopril",
  "status": "active",
  "created_at": "2026-04-22T10:30:00Z"
}
```

**Response Model**: `MedicationResponse`

---

## 6.6 Update Medication

**Endpoint**: `PUT /v1/questionnaire/{user_id}/medications/{medication_id}`

**Request Body**:
```json
{
  "dosage": "5mg",
  "frequency": "once daily",
  "notes": "Reduced dosage per doctor's recommendation"
}
```

**Success Response** (200):
```json
{
  "medication_id": "MED_12346",
  "updated": true,
  "updated_at": "2026-04-22T11:00:00Z"
}
```

---

## 6.7 Stop Medication

**Endpoint**: `POST /v1/questionnaire/{user_id}/medications/{medication_id}/stop`

**Request Body**:
```json
{
  "stop_date": "2026-04-22",
  "reason": "Side effects resolved",
  "final_notes": "Patient tolerating well without medication"
}
```

**Success Response** (200):
```json
{
  "medication_id": "MED_12346",
  "status": "stopped",
  "stopped_at": "2026-04-22T11:00:00Z"
}
```

---

## 6.8 Medication Action Endpoints

**Other Endpoints**:
- `POST /v1/questionnaire/{user_id}/medications/{medication_id}/pause` - Temporarily pause medication
- `POST /v1/questionnaire/{user_id}/medications/{medication_id}/resume` - Resume paused medication
- `POST /v1/questionnaire/{user_id}/medications/{medication_id}/reactivate` - Reactivate stopped medication
- `DELETE /v1/questionnaire/{user_id}/medications/{medication_id}` - Delete medication entry

---

## 6.9 Get Medication History

**Endpoint**: `GET /v1/questionnaire/{user_id}/medications/history`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "medication_history": [
    {
      "medication_id": "MED_12345",
      "name": "Metformin",
      "status": "active",
      "start_date": "2026-01-15",
      "changes": [
        {
          "date": "2026-03-01",
          "change": "dosage_increased",
          "old_value": "500mg",
          "new_value": "1000mg"
        }
      ]
    }
  ]
}
```

**Response Model**: `MedicationHistoryResponse`

---

# 7. PATIENT DASHBOARD

## 7.1 Get All Patients

**Endpoint**: `GET /patients`

**Query Parameters**:
```
?status=active&limit=50&offset=0
```

**Success Response** (200):
```json
{
  "patients": [
    {
      "user_id": "U12345",
      "name": "John Doe",
      "email": "john@example.com",
      "age": 45,
      "status": "active",
      "protocol_status": "generated",
      "last_review": "2026-04-20"
    }
  ],
  "total": 25,
  "limit": 50,
  "offset": 0
}
```

---

## 7.2 Get Patient Info

**Endpoint**: `GET /patient-info/{user_id}`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "name": "John Doe",
  "email": "john@example.com",
  "phone": "+1-555-123-4567",
  "age": 45,
  "gender": "male",
  "height_cm": 175,
  "weight_kg": 80,
  "medical_conditions": ["Type 2 Diabetes"],
  "allergies": ["Penicillin"],
  "emergency_contact": "Jane Doe (+1-555-987-6543)"
}
```

---

## 7.3 Get Patient Report

**Endpoint**: `GET /report/{user_id}`

**Query Parameters**:
```
?date_from=2026-04-01&date_to=2026-04-22
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "name": "John Doe",
  "report_period": {
    "from": "2026-04-01",
    "to": "2026-04-22"
  },
  "health_summary": {
    "glucose_control": "improved",
    "weight_change": "-2.5 kg",
    "medication_adherence": 92,
    "protocol_adherence": 85
  },
  "key_metrics": {
    "average_glucose": 135,
    "tir": 65.5,
    "hba1c_trend": "improving"
  },
  "recommendations": [
    "Continue current protocol",
    "Increase water intake"
  ]
}
```

---

## 7.4 Get Comparison Report

**Endpoint**: `GET /report/comparison/{user_id}`

**Query Parameters**:
```
?period=monthly
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "comparisons": [
    {
      "metric": "average_glucose",
      "previous_month": 145,
      "current_month": 135,
      "change": -10,
      "change_percent": -6.9,
      "trend": "improving"
    }
  ]
}
```

---

## 7.5 Get Patient Notes

**Endpoint**: `GET /notes/{user_id}`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "notes": [
    {
      "note_id": "N_12345",
      "author": "Dr. Smith",
      "content": "Patient responding well to protocol. Glucose control improving.",
      "note_type": "clinical",
      "created_at": "2026-04-22T10:30:00Z",
      "updated_at": "2026-04-22T10:30:00Z"
    }
  ]
}
```

---

## 7.6 Create Note

**Endpoint**: `POST /notes`

**Request Body**:
```json
{
  "user_id": "U12345",
  "content": "Patient reports improved energy levels. Reducing exercise soreness.",
  "note_type": "clinical",
  "tags": ["protocol_response", "positive_progress"]
}
```

**Success Response** (201):
```json
{
  "note_id": "N_12346",
  "user_id": "U12345",
  "created_at": "2026-04-22T11:00:00Z"
}
```

---

## 7.7 Update Note

**Endpoint**: `PUT /notes/{note_id}`

**Request Body**:
```json
{
  "content": "Updated note with additional observations...",
  "tags": ["updated"]
}
```

**Success Response** (200):
```json
{
  "note_id": "N_12346",
  "updated": true,
  "updated_at": "2026-04-22T11:30:00Z"
}
```

---

## 7.8 Delete Note

**Endpoint**: `DELETE /notes/{note_id}`

**Success Response** (204):
No content

---

## 7.9 Get Note Statistics

**Endpoint**: `GET /notes/{user_id}/stats`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "stats": {
    "total_notes": 24,
    "clinical_notes": 15,
    "progress_notes": 9,
    "average_notes_per_week": 2.4,
    "last_note_date": "2026-04-22",
    "tags": ["protocol_response", "positive_progress", "compliance"]
  }
}
```

---

## 7.10 Check Patient Status

**Endpoint**: `GET /check/{user_id}`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "status": "active",
  "protocol_ready": true,
  "last_sync": "2026-04-22T10:30:00Z",
  "data_completeness": 92,
  "next_review_due": "2026-04-29"
}
```

---

## 7.11 Update Check Status

**Endpoint**: `POST /check/{user_id}`

**Request Body**:
```json
{
  "status": "active",
  "review_date": "2026-04-22",
  "reviewer": "Dr. Smith",
  "review_notes": "Status review completed"
}
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "status_updated": true
}
```

---

# 8. LIFESTYLE

## 8.1 Create Lifestyle Info

**Endpoint**: `POST /v1/lifestyle/{user_id}`

**Request Body**:
```json
{
  "wake_time": "06:00",
  "sleep_time": "23:00",
  "work_start": "09:00",
  "work_end": "17:00",
  "work_type": "sedentary",
  "cultural_food_preference": "Indian",
  "activity_level": "moderate",
  "exercise_frequency": "3-4 times per week",
  "stress_level": "moderate",
  "alcohol_consumption": "occasional"
}
```

**Success Response** (201):
```json
{
  "lifestyle_id": "LS_12345",
  "user_id": "U12345",
  "created_at": "2026-04-22T10:30:00Z"
}
```

**Response Model**: `LifestyleInfoResponse`

---

## 8.2 Get Lifestyle Info

**Endpoint**: `GET /v1/lifestyle/{user_id}`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "lifestyle": {
    "wake_time": "06:00",
    "sleep_time": "23:00",
    "work_start": "09:00",
    "work_end": "17:00",
    "activity_level": "moderate",
    "cultural_food_preference": "Indian"
  }
}
```

---

## 8.3 Delete Lifestyle Info

**Endpoint**: `DELETE /v1/lifestyle/{user_id}`

**Success Response** (204):
No content

---

# 9. LIFECYCLE

## 9.1 Get Lifecycle Stage

**Endpoint**: `GET /v1/lifecycle/{user_id}`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "current_stage": "protocol_active",
  "stages_completed": [
    "registration",
    "data_collection",
    "baseline_assessment"
  ],
  "created_at": "2026-04-01",
  "updated_at": "2026-04-22"
}
```

---

## 9.2 Update Lifecycle Stage

**Endpoint**: `POST /v1/lifecycle/{user_id}/stage`

**Request Body**:
```json
{
  "stage": "protocol_active",
  "notes": "User data complete, protocol ready"
}
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "stage": "protocol_active",
  "updated_at": "2026-04-22T11:00:00Z"
}
```

---

## 9.3 Mark User Active

**Endpoint**: `POST /v1/lifecycle/{user_id}/mark-active`

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "status": "active",
  "marked_at": "2026-04-22T11:00:00Z"
}
```

---

## 9.4 Mark User Protocol Ready

**Endpoint**: `POST /v1/lifecycle/{user_id}/mark-protocol-ready`

**Request Body**:
```json
{
  "baseline_completed": true,
  "data_complete": true
}
```

**Success Response** (200):
```json
{
  "user_id": "U12345",
  "protocol_ready": true,
  "marked_at": "2026-04-22T11:00:00Z"
}
```

---

# 10. PAYMENTS

## 10.1 Get Plans

**Endpoint**: `GET /plans`

**Success Response** (200):
```json
{
  "plans": [
    {
      "plan_id": "PL_001",
      "name": "Basic",
      "price": 29.99,
      "currency": "USD",
      "billing_cycle": "monthly",
      "features": [
        "Health metrics tracking",
        "Basic reports"
      ]
    },
    {
      "plan_id": "PL_002",
      "name": "Premium",
      "price": 79.99,
      "currency": "USD",
      "billing_cycle": "monthly",
      "features": [
        "Health metrics tracking",
        "Advanced reports",
        "Staff consultation",
        "Protocol generation"
      ]
    }
  ]
}
```

---

## 10.2 Create User Plan

**Endpoint**: `POST /user-plans`

**Request Body**:
```json
{
  "user_id": "U12345",
  "plan_id": "PL_002",
  "start_date": "2026-04-22",
  "payment_method": "credit_card"
}
```

**Success Response** (201):
```json
{
  "user_plan_id": "UP_12345",
  "user_id": "U12345",
  "plan_id": "PL_002",
  "status": "active",
  "started_at": "2026-04-22"
}
```

---

## 10.3 Initiate Payment

**Endpoint**: `POST /payments/initiate`

**Request Body**:
```json
{
  "user_id": "U12345",
  "plan_id": "PL_002",
  "amount": 79.99,
  "currency": "USD",
  "payment_method": "credit_card",
  "card_token": "tok_visa"
}
```

**Success Response** (200):
```json
{
  "payment_id": "PAY_12345",
  "status": "pending",
  "amount": 79.99,
  "currency": "USD",
  "client_secret": "pi_xxxxx"
}
```

---

## 10.4 Payment Webhook

**Endpoint**: `POST /payments/webhook`

**Description**: Stripe webhook handler for payment updates

**Request Body** (from Stripe):
```json
{
  "id": "evt_xxxxx",
  "type": "payment_intent.succeeded",
  "data": {
    "object": {
      "id": "pi_xxxxx",
      "amount": 7999,
      "currency": "usd",
      "status": "succeeded",
      "metadata": {
        "user_id": "U12345"
      }
    }
  }
}
```

**Success Response** (200):
```json
{
  "received": true,
  "processed": true
}
```

---

## 10.5 Update Kit Order

**Endpoint**: `PATCH /kit-orders/{kit_order_id}`

**Request Body**:
```json
{
  "status": "shipped",
  "tracking_number": "1Z999AA10123456784",
  "estimated_delivery": "2026-04-25"
}
```

**Success Response** (200):
```json
{
  "kit_order_id": "KO_12345",
  "status": "shipped",
  "updated_at": "2026-04-22T11:00:00Z"
}
```

---

## 10.6 Create Blood Test Order

**Endpoint**: `POST /blood-tests`

**Request Body**:
```json
{
  "user_id": "U12345",
  "test_type": "comprehensive_metabolic_panel",
  "collection_method": "home_kit",
  "preferred_date": "2026-04-24"
}
```

**Success Response** (201):
```json
{
  "blood_test_id": "BT_12345",
  "user_id": "U12345",
  "status": "ordered",
  "test_type": "comprehensive_metabolic_panel"
}
```

---

## 10.7 Update Blood Test

**Endpoint**: `PATCH /blood-tests/{blood_test_id}`

**Request Body**:
```json
{
  "status": "completed",
  "collection_date": "2026-04-24",
  "results_url": "https://s3.amazonaws.com/.../results.pdf"
}
```

**Success Response** (200):
```json
{
  "blood_test_id": "BT_12345",
  "status": "completed",
  "updated_at": "2026-04-24T15:00:00Z"
}
```

---

## 10.8 Create Lab Report

**Endpoint**: `POST /lab-reports`

**Request Body**:
```json
{
  "user_id": "U12345",
  "blood_test_id": "BT_12345",
  "report_type": "hematology",
  "lab_name": "Quest Diagnostics",
  "report_date": "2026-04-24",
  "results": {
    "hba1c_pct": 7.2,
    "fbg_mgdl": 145,
    "triglycerides_mgdl": 180,
    "hdl_mgdl": 45,
    "ldl_mgdl": 100
  }
}
```

**Success Response** (201):
```json
{
  "lab_report_id": "LR_12345",
  "user_id": "U12345",
  "created_at": "2026-04-24T16:00:00Z"
}
```

---

# 11. PROTOCOL GENERATION

## 11.1 Compute Protocol Now

**Endpoint**: `POST /compute_now`

**Request Body**:
```json
{
  "user_id": "U12345",
  "patient_id": "P001",
  "force_recompute": false
}
```

**Success Response** (200):
```json
{
  "status": "computed",
  "computation_id": "COMP_12345",
  "protocol": { /* full protocol */ }
}
```

---

## 11.2 Score Patient Data

**Endpoint**: `POST /score`

**Request Body**:
```json
{
  "patient_id": "P001",
  "baseline": { /* baseline data */ },
  "metrics": { /* patient metrics */ }
}
```

**Success Response** (200):
```json
{
  "score_id": "S_12345",
  "overall_score": 78,
  "component_scores": {
    "glucose_control": 82,
    "medication_compliance": 85,
    "lifestyle_adherence": 72
  }
}
```

---

## 11.3 Generate Complete Protocol

**Endpoint**: `POST /protocol/generate_complete`

**Request Body**:
```json
{
  "patient_id": "P001",
  "baseline": { /* complete baseline data */ },
  "duration_weeks": 12,
  "include_weekly_targets": true
}
```

**Success Response** (200):
```json
{
  "protocol_id": "PROT_12345",
  "status": "generated",
  "protocol": { /* full protocol data */ },
  "weekly_targets": [ /* weekly breakdowns */ ]
}
```

---

## 11.4 Preview Protocol Parameters

**Endpoint**: `POST /protocol/preview_params`

**Request Body**:
```json
{
  "patient_id": "P001",
  "baseline": { /* baseline data */ }
}
```

**Success Response** (200):
```json
{
  "preview_id": "PREV_12345",
  "parameters": {
    "calorie_deficit": 500,
    "macros": {
      "carbs_percent": 45,
      "protein_percent": 25,
      "fat_percent": 30
    },
    "exercise_recommendations": { /* exercise data */ }
  }
}
```

---

## 11.5 Other Protocol Endpoints

**Calculate Deficit Recommendations**:
```
POST /protocol/calculate_deficit_recommendations
- Calculates recommended calorie deficit based on goals
```

**Analyze Supplements**:
```
POST /protocol/analyze_supplements
- Analyzes supplement recommendations based on baseline
```

**Validate Baseline**:
```
POST /protocol/validate_baseline
- Validates completeness and accuracy of baseline data
```

**Get Patient Protocols**:
```
GET /protocol/patient_protocols/{patient_name}
- Retrieves all protocols for a specific patient
```

**Get Protocol Statistics**:
```
GET /protocol/statistics
- Returns aggregate protocol generation statistics
```

**List Patients**:
```
GET /list_patients
- Lists all patients in system
```

---

# 12. S3 STORAGE

## 12.1 Upload File

**Endpoint**: `POST /upload`

**Description**: Upload file to S3 storage

**Request Form Data**:
```
file: [binary file data]
user_id: U12345
file_type: lab_report
description: Q1 Lab Results
```

**Success Response** (201):
```json
{
  "file_id": "F_12345",
  "user_id": "U12345",
  "file_url": "https://s3.amazonaws.com/healthsync/files/...",
  "file_type": "lab_report",
  "uploaded_at": "2026-04-22T11:00:00Z"
}
```

---

## 12.2 Get Download URL

**Endpoint**: `GET /download-url`

**Query Parameters**:
```
?file_id=F_12345
```

**Success Response** (200):
```json
{
  "file_id": "F_12345",
  "download_url": "https://s3.amazonaws.com/healthsync/files/...",
  "expires_at": "2026-04-22T12:00:00Z"
}
```

---

## 12.3 Get Orphaned Uploads

**Endpoint**: `GET /orphaned-uploads`

**Description**: Get list of files without associated records

**Query Parameters**:
```
?older_than_days=30
```

**Success Response** (200):
```json
{
  "orphaned_files": [
    {
      "file_id": "F_old001",
      "uploaded_at": "2026-03-15",
      "size_bytes": 2048000,
      "status": "orphaned"
    }
  ],
  "total": 5
}
```

---

# 13. STAFF AUTHENTICATION

## 13.1 Staff Signup

**Endpoint**: `POST /signup`

**Request Body**:
```json
{
  "username": "dr_smith",
  "email": "dr.smith@healthsync.com",
  "password": "securePassword123!",
  "full_name": "Dr. James Smith",
  "license_number": "MD123456",
  "specialization": "Endocrinology",
  "organization": "Health Clinic"
}
```

**Success Response** (201):
```json
{
  "staff_id": "S_12345",
  "username": "dr_smith",
  "email": "dr.smith@healthsync.com",
  "created_at": "2026-04-22T10:30:00Z",
  "access_token": "jwt_token_here"
}
```

---

## 13.2 Staff Login

**Endpoint**: `POST /login`

**Request Body**:
```json
{
  "username": "dr_smith",
  "password": "securePassword123!"
}
```

**Success Response** (200):
```json
{
  "staff_id": "S_12345",
  "username": "dr_smith",
  "email": "dr.smith@healthsync.com",
  "access_token": "jwt_token_here",
  "token_type": "bearer",
  "expires_in": 3600,
  "last_login": "2026-04-22T14:30:00Z"
}
```

---

# 14. CONFIGURATION

## 14.1 Get Video Call URL

**Endpoint**: `GET /video-call-url`

**Success Response** (200):
```json
{
  "video_call_url": "https://revival365.ddns.net:8080/webview.html",
  "call_type": "webrtc",
  "configuration": {
    "iceServers": [ /* STUN/TURN servers */ ],
    "maxParticipants": 2,
    "mediaConstraints": {
      "video": true,
      "audio": true
    }
  }
}
```

---

# END OF DOCUMENTATION

**Document Version**: 1.0  
**Last Updated**: April 22, 2026  
**Created By**: Claude Code System
