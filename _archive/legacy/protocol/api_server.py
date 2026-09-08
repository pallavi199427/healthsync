"""
External API Server - Mock Implementation
This server simulates the external patient management system API.

Run this server on port 9000:
    python api_server.py

The main metabolic twin app will connect to this server.
"""

from flask import Flask, jsonify, request
from flask_cors import CORS
import json
from typing import Dict, List, Optional
import os
from datetime import datetime

app = Flask(__name__)
CORS(app)

# ===========================================
# MOCK DATA - Replace with actual database
# ===========================================

MOCK_PATIENTS = [
    {
        "patient_id": "P001",
        "name": "Rajesh Kumar",
        "age": 45,
        "has_protocol": True,
        "last_visit": "2025-09-15"
    },
    {
        "patient_id": "P002",
        "name": "Priya Sharma",
        "age": 52,
        "has_protocol": False,
        "last_visit": "2025-09-28"
    },
    {
        "patient_id": "P003",
        "name": "Amit Patel",
        "age": 58,
        "has_protocol": True,
        "last_visit": "2025-09-20"
    }
]

MOCK_PATIENT_REPORTS = {
    "P001": {
        "patient_id": "P001",
        "name": "Rajesh Kumar",
        "demographics": {
            "age": 45,
            "gender": "male",
            "height_cm": 175,
            "weight_kg": 92
        },
        "lab_reports": {
            "hba1c_pct": 8.2,
            "fbg_mgdl": 152,
            "triglycerides_mgdl": 210,
            "hdl_mgdl": 38,
            "ldl_mgdl": 145,
            "bodyfat_pct": 34,
            "bodyfat_method": "dexa_scan",
            "egfr": 82,
            "creatinine_mgdl": 1.1,
            "vitamin_b12_pg_ml": 350,
            "vitamin_d_ng_ml": 22
        },
        "body_measurements": {
            "waist_cm": 98,
            "neck_cm": 40,
            "hip_cm": None
        },
        "lifestyle": {
            "wake_time": "06:00",
            "sleep_time": "22:30",
            "work_start": "09:00",
            "work_end": "18:00",
            "diet_preferences": "vegetarian",
            "activity_level": "sedentary"
        },
        "current_medications": [
            {"name": "Metformin", "dose": "1000mg", "frequency": "twice_daily", "times": ["08:00", "20:00"]},
            {"name": "Glimepiride", "dose": "2mg", "frequency": "once_daily", "times": ["08:00"]}
        ],
        "current_supplements": [
            {"name": "Vitamin D3", "dose": "2000 IU", "frequency": "once_daily", "times": ["08:00"]},
            {"name": "Omega-3", "dose": "1000mg", "frequency": "twice_daily", "times": ["08:00", "20:00"]}
        ],
        "contraindications": []
    },
    "P002": {
        "patient_id": "P002",
        "name": "Priya Sharma",
        "demographics": {
            "age": 52,
            "gender": "female",
            "height_cm": 162,
            "weight_kg": 78
        },
        "lab_reports": {
            "hba1c_pct": 7.8,
            "fbg_mgdl": 145,
            "triglycerides_mgdl": 195,
            "hdl_mgdl": 42,
            "ldl_mgdl": 130,
            "bodyfat_pct": None,
            "bodyfat_method": None,
            "egfr": 88,
            "creatinine_mgdl": 0.9,
            "vitamin_b12_pg_ml": 180,
            "vitamin_d_ng_ml": 18
        },
        "body_measurements": {
            "waist_cm": 88,
            "neck_cm": 34,
            "hip_cm": 105
        },
        "lifestyle": {
            "wake_time": "06:30",
            "sleep_time": "22:00",
            "work_start": "09:30",
            "work_end": "17:30",
            "diet_preferences": "vegetarian",
            "activity_level": "light"
        },
        "current_medications": [
            {"name": "Metformin", "dose": "500mg", "frequency": "twice_daily", "times": ["09:00", "21:00"]}
        ],
        "current_supplements": [
            {"name": "Vitamin B12", "dose": "1000 mcg", "frequency": "once_daily", "times": ["09:00"]}
        ],
        "contraindications": []
    },
    "P003": {
        "patient_id": "P003",
        "name": "Amit Patel",
        "demographics": {
            "age": 58,
            "gender": "male",
            "height_cm": 168,
            "weight_kg": 85
        },
        "lab_reports": {
            "hba1c_pct": 9.1,
            "fbg_mgdl": 168,
            "triglycerides_mgdl": 245,
            "hdl_mgdl": 35,
            "ldl_mgdl": 155,
            "bodyfat_pct": None,
            "bodyfat_method": None,
            "egfr": 75,
            "creatinine_mgdl": 1.3,
            "vitamin_b12_pg_ml": 425,
            "vitamin_d_ng_ml": 35
        },
        "body_measurements": {
            "waist_cm": 102,
            "neck_cm": 42,
            "hip_cm": None
        },
        "lifestyle": {
            "wake_time": "05:30",
            "sleep_time": "22:00",
            "work_start": "08:30",
            "work_end": "17:00",
            "diet_preferences": "indian_continental",
            "activity_level": "moderate"
        },
        "current_medications": [
            {"name": "Metformin", "dose": "1000mg", "frequency": "twice_daily", "times": ["07:30", "19:30"]},
            {"name": "Sitagliptin", "dose": "100mg", "frequency": "once_daily", "times": ["07:30"]}
        ],
        "current_supplements": [],
        "contraindications": ["kidney_disease"]
    }
}

STORED_PROTOCOLS = {}
STORED_WEEKLY_TARGETS = {}

ACTIVITY_LIBRARY = {
    "categories": {
        "cardio": {"name": "Cardiovascular", "activities": []},
        "strength": {"name": "Strength Training", "activities": []},
        "mobility": {"name": "Mobility & Flexibility", "activities": []}
    }
}

MEAL_PLANNING_POLICY = {
    "meal_count_options": {
        1: {"name": "OMAD", "description": "Single meal daily with extended fasting", "fasting_hours": 23},
        2: {"name": "Two Meal Split", "description": "Two meals with 6-8 hour fasting between", "fasting_hours": 16},
        3: {"name": "Three Meals", "description": "Traditional meal structure", "fasting_hours": 12},
        4: {"name": "Four Meals", "description": "Multiple smaller meals", "fasting_hours": 8}
    },
    "carb_distribution_strategies": {
        "distributed": {"name": "Distributed Carbs", "description": "Carbs spread evenly across meals"},
        "moderate": {"name": "Moderate Concentration", "description": "Carbs concentrated in 2 main meals"},
        "aggressive": {"name": "Aggressive Concentration", "description": "ALL carbs in single meal"}
    }
}

# ===========================================
# API ENDPOINTS
# ===========================================

@app.route('/api/patients', methods=['GET'])
def get_patients():
    print("[API] Fetching patient list")
    return jsonify({"success": True, "patients": MOCK_PATIENTS})

@app.route('/api/external/patients', methods=['GET'])
def get_external_patients():
    """Main endpoint for UI patient list"""
    print("[API] Fetching external patient list")
    return jsonify({"success": True, "patients": MOCK_PATIENTS})

@app.route('/api/patient/<patient_id>/reports', methods=['GET'])
def get_patient_reports(patient_id: str):
    print(f"[API] Fetching reports for patient: {patient_id}")
    if patient_id not in MOCK_PATIENT_REPORTS:
        return jsonify({"success": False, "error": "Patient not found"}), 404
    return jsonify({"success": True, "reports": MOCK_PATIENT_REPORTS[patient_id]})

@app.route('/api/external/patient/<patient_id>/reports', methods=['GET'])
def get_external_patient_reports(patient_id: str):
    print(f"[API] Fetching external reports for patient: {patient_id}")
    if patient_id not in MOCK_PATIENT_REPORTS:
        return jsonify({"success": False, "error": "Patient not found"}), 404
    reports = MOCK_PATIENT_REPORTS[patient_id]
    return jsonify({
        "success": True,
        "patient_id": patient_id,
        "reports": reports,
        "enhanced_baseline": transform_reports_to_baseline(reports),
        "form_data": transform_reports_to_form_data(reports)
    })

@app.route('/api/patient/<patient_id>/protocol', methods=['GET'])
def get_patient_protocol(patient_id: str):
    print(f"[API] Checking protocol for patient: {patient_id}")
    if patient_id in STORED_PROTOCOLS:
        return jsonify({
            "success": True,
            "exists": True,
            "protocol": STORED_PROTOCOLS[patient_id],
            "weekly_targets": STORED_WEEKLY_TARGETS.get(patient_id),
            "timestamp": datetime.now().strftime("%Y%m%d_%H%M%S")
        })
    return jsonify({"success": True, "exists": False})

@app.route('/api/external/patient/<patient_id>/protocol/check', methods=['GET'])
def check_patient_protocol(patient_id: str):
    print(f"[API] Checking external protocol for patient: {patient_id}")
    if patient_id in STORED_PROTOCOLS:
        return jsonify({
            "success": True,
            "exists": True,
            "protocol": STORED_PROTOCOLS[patient_id],
            "weekly_targets": STORED_WEEKLY_TARGETS.get(patient_id),
            "timestamp": datetime.now().strftime("%Y%m%d_%H%M%S")
        })
    return jsonify({"success": True, "exists": False})

@app.route('/api/patient/<patient_id>/protocol', methods=['POST'])
def save_patient_protocol(patient_id: str):
    print(f"[API] Saving protocol for patient: {patient_id}")
    data = request.json
    protocol_data = data.get('protocol')
    if not protocol_data:
        return jsonify({"success": False, "error": "Protocol data is required"}), 400
    
    STORED_PROTOCOLS[patient_id] = protocol_data
    os.makedirs('stored_protocols', exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"stored_protocols/{patient_id}_protocol_{timestamp}.json"
    with open(filename, 'w', encoding='utf-8') as f:
        json.dump(protocol_data, f, indent=2, ensure_ascii=False)
    
    return jsonify({"success": True, "message": "Protocol saved successfully", "timestamp": timestamp})

@app.route('/api/patient/<patient_id>/weekly-targets', methods=['POST'])
def save_weekly_targets(patient_id: str):
    print(f"[API] Saving weekly targets for patient: {patient_id}")
    data = request.json
    weekly_data = data.get('weekly_targets')
    if not weekly_data:
        return jsonify({"success": False, "error": "Weekly targets data is required"}), 400
    
    STORED_WEEKLY_TARGETS[patient_id] = weekly_data
    os.makedirs('stored_weekly_targets', exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"stored_weekly_targets/{patient_id}_weekly_targets_{timestamp}.json"
    with open(filename, 'w', encoding='utf-8') as f:
        json.dump(weekly_data, f, indent=2, ensure_ascii=False)
    
    return jsonify({"success": True, "message": "Weekly targets saved successfully", "timestamp": timestamp})

@app.route('/api/policy/activity_library', methods=['GET'])
def get_activity_library():
    print("[API] Fetching activity library")
    return jsonify({"success": True, "library": ACTIVITY_LIBRARY})

@app.route('/api/policy/meal_planning_rules', methods=['GET'])
def get_meal_planning_rules():
    print("[API] Fetching meal planning rules")
    return jsonify({
        "success": True,
        "meal_count_options": MEAL_PLANNING_POLICY["meal_count_options"],
        "carb_distribution_strategies": MEAL_PLANNING_POLICY["carb_distribution_strategies"]
    })

@app.route('/health', methods=['GET'])
def health_check():
    return jsonify({"status": "healthy", "service": "External Patient API", "version": "1.0.0"})

# ===========================================
# HELPER FUNCTIONS
# ===========================================

def transform_reports_to_baseline(reports):
    if not reports:
        return None
    return {
        "patient_profile": {
            "demographics": {
                "name": reports.get("name", ""),
                "age": reports["demographics"]["age"],
                "gender": reports["demographics"]["gender"],
                "height_cm": reports["demographics"]["height_cm"],
                "weight_kg": reports["demographics"]["weight_kg"],
                "patient_id": reports.get("patient_id")
            },
            "metabolic_baseline": {
                "hba1c_pct": reports["lab_reports"]["hba1c_pct"],
                "fbg_mgdl": reports["lab_reports"]["fbg_mgdl"],
                "tg_mg_dl": reports["lab_reports"].get("triglycerides_mgdl"),
                "hdl_mg_dl": reports["lab_reports"].get("hdl_mgdl"),
                "ldl_mg_dl": reports["lab_reports"].get("ldl_mgdl"),
                "bodyfat_pct": reports["lab_reports"].get("bodyfat_pct"),
                "egfr": reports["lab_reports"].get("egfr"),
                "creatinine_mg_dl": reports["lab_reports"].get("creatinine_mgdl")
            },
            "lab_results": {
                "vitamin_b12": reports["lab_reports"].get("vitamin_b12_pg_ml"),
                "vitamin_d": reports["lab_reports"].get("vitamin_d_ng_ml")
            },
            "lifestyle_constraints": {
                "wake_time": reports["lifestyle"]["wake_time"],
                "sleep_time": reports["lifestyle"]["sleep_time"],
                "work_schedule": f"{reports['lifestyle']['work_start']}-{reports['lifestyle']['work_end']}",
                "cultural_food_preference": reports["lifestyle"]["cultural_food_preference"],
                "activity_level": reports["lifestyle"]["activity_level"]
            },
            "medical_history": {
                "current_medications": reports.get("current_medications", []),
                "current_supplements": reports.get("current_supplements", []),
                "contraindications": reports.get("contraindications", [])
            }
        }
    }

def transform_reports_to_form_data(reports):
    if not reports:
        return {}
    return {
        "demographics": reports["demographics"],
        "metabolic": {
            "hba1c_pct": reports["lab_reports"].get("hba1c_pct"),
            "fbg_mgdl": reports["lab_reports"].get("fbg_mgdl"),
            "tg_mg_dl": reports["lab_reports"].get("triglycerides_mgdl"),
            "hdl_mg_dl": reports["lab_reports"].get("hdl_mgdl"),
            "ldl_mg_dl": reports["lab_reports"].get("ldl_mgdl"),
            "bodyfat_pct": reports["lab_reports"].get("bodyfat_pct"),
            "egfr": reports["lab_reports"].get("egfr"),
            "creatinine_mg_dl": reports["lab_reports"].get("creatinine_mgdl"),
            "body_measurements": reports.get("body_measurements", {})
        },
        "body_measurements": reports.get("body_measurements", {}),
        "lab_results": {
            "vitamin_b12": reports["lab_reports"].get("vitamin_b12_pg_ml"),
            "vitamin_d": reports["lab_reports"].get("vitamin_d_ng_ml")
        },
        "lifestyle": reports["lifestyle"],
        "medications": reports.get("current_medications", []),
        "supplements": reports.get("current_supplements", []),
        "contraindications": reports.get("contraindications", [])
    }

# ===========================================
# MAIN
# ===========================================

if __name__ == '__main__':
    print("="*60)
    print("External Patient API Server")
    print("="*60)
    print("Running on: http://localhost:9000")
    print("\nAvailable endpoints:")
    print(" GET  /api/patients")
    print(" GET  /api/external/patients")
    print(" GET  /api/patient/<id>/reports")
    print(" GET  /api/external/patient/<id>/reports")
    print(" GET  /api/patient/<id>/protocol")
    print(" GET  /api/external/patient/<id>/protocol/check")
    print(" POST /api/patient/<id>/protocol")
    print(" POST /api/patient/<id>/weekly-targets")
    print(" GET  /api/policy/activity_library")
    print(" GET  /api/policy/meal_planning_rules")
    print(" GET  /health")
    print("="*60)
    app.run(host='0.0.0.0', port=9000, debug=True)