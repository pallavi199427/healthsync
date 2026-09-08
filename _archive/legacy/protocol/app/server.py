import requests
from flask import Flask, render_template, request, jsonify
from flask_cors import CORS
import json
import os
import datetime
import traceback
import sys
from app.engines.macro_calculator import calculate_protocol_macros, calculate_safe_deficit_range, get_recommended_deficit
from flask import jsonify, request  # Already there, but confirm
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# ===========================================
# IMPORTS - CRITICAL FIX
# ===========================================

try:
    from app.engines.protocol_generator import generate_complete_protocol
    from app.engines.weekly_progression import calculate_weekly_progression
    from app.engines.macro_calculator import get_recommended_deficit, calculate_safe_deficit_range
    from app.engines.supplement_optimizer import analyze_supplement_needs
    from app.engines.current_state import compute_now
    from app.engines.scoring import compute_scores
    from app.engines.delegate import get_policy
    print("[INIT] Successfully imported all engine modules")
except ImportError as e:
    print(f"[WARNING] Could not import engine modules: {e}")
    print("[WARNING] Some endpoints may not work until engine modules are properly configured")

try:
    from app.external_api_helper import (
        fetch_patient_list,
        fetch_patient_reports,
        check_existing_protocol,
        post_protocol_to_external_api,
        post_weekly_targets_to_external_api,
        transform_reports_to_baseline,
        transform_baseline_to_form_data
    )
    print("[INIT] Successfully imported external API helper functions")
except ImportError as e:
    print(f"[CRITICAL ERROR] Failed to import external_api_helper: {e}")
    print("[CRITICAL ERROR] This is required for the application to work!")
    raise

import pathlib as _pathlib
_base = _pathlib.Path(__file__).parent.parent
app = Flask(__name__, template_folder=str(_base / 'templates'), static_folder=str(_base / 'static'))
CORS(app)

patient_database = {}

# ===========================================
# DATABASE MANAGEMENT
# ===========================================

def load_patient_database():
    global patient_database
    try:
        if os.path.exists('patient_data.json'):
            with open('patient_data.json', 'r') as f:
                patient_database = json.load(f)
            print(f"[INIT] Loaded {len(patient_database)} patients from database")
        else:
            patient_database = {}
            print("[INIT] No existing patient database found, starting fresh")
    except Exception as e:
        print(f"[ERROR] Error loading patient database: {e}")
        patient_database = {}

def save_patient_database():
    try:
        with open('patient_data.json', 'w') as f:
            json.dump(patient_database, f, indent=2, default=str)
        print(f"[DB] Saved {len(patient_database)} patients to database")
    except Exception as e:
        print(f"[ERROR] Error saving patient database: {e}")

# ===========================================
# BASIC ROUTES
# ===========================================

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/list_patients')
def list_patients():
    try:
        patients = []
        for name, data in patient_database.items():
            patients.append({
                'name': name,
                'last_updated': data.get('last_updated', datetime.datetime.now().isoformat()),
                'protocol_count': len(data.get('protocols', [])),
                'created_at': data.get('created_at', datetime.datetime.now().isoformat())
            })
        return jsonify(patients)
    except Exception as e:
        return jsonify({"error": f"Failed to list patients: {str(e)}"}), 500

# ===========================================
# EXTERNAL API INTEGRATION ENDPOINTS
# ===========================================

@app.route('/api/external/patients', methods=['GET'])
def get_external_patients():
    try:
        print(f"[MAIN] Fetching patients using external API helper")
        patients = fetch_patient_list()

        if patients:
            print(f"[MAIN] Successfully fetched {len(patients)} patients from external APIs")
            return jsonify({
                "success": True,
                "patients": patients
            })
        else:
            print(f"[MAIN] No patients returned from external APIs")
            return jsonify({
                "success": False,
                "error": "No patients found"
            }), 404

    except Exception as e:
        print(f"[ERROR] Error fetching external patients: {str(e)}")
        traceback.print_exc()
        return jsonify({
            "success": False,
            "error": f"Failed to fetch patients: {str(e)}"
        }), 500

@app.route('/api/external/health', methods=['GET'])
def check_external_apis_health():
    """
    Check health of FastAPI backend
    """
    try:
        from app.config import API_PORT_8000_BASE, api_path
        import datetime

        def check_api(base_url, endpoint="/health"):
            try:
                response = requests.get(f"{base_url}{endpoint}", timeout=5, verify=False)
                return response.status_code == 200
            except:
                return False

        port_8000_healthy = check_api(API_PORT_8000_BASE, "/healthz")
        port_8000_patients = check_api(API_PORT_8000_BASE, "/api/patients")

        all_healthy = port_8000_healthy and port_8000_patients

        return jsonify({
            "healthy": all_healthy,
            "apis": {
                "port_8000_fastapi": {
                    "url": API_PORT_8000_BASE,
                    "healthy": port_8000_healthy,
                    "description": "FastAPI backend (all patient data, reports, protocols)"
                },
                "port_8000_patients": {
                    "url": f"{API_PORT_8000_BASE}/api/patients",
                    "healthy": port_8000_patients,
                    "description": "Patient API endpoints"
                }
            },
            "timestamp": datetime.datetime.now().isoformat()
        }), 200 if all_healthy else 503

    except Exception as e:
        print(f"[ERROR] Health check failed: {str(e)}")
        return jsonify({
            "healthy": False,
            "error": str(e)
        }), 500

@app.route('/api/external/patient/<patient_id>/reports', methods=['GET'])
def get_patient_reports(patient_id):
    try:
        print(f"[MAIN] Fetching reports for patient: {patient_id}")
        
        reports = fetch_patient_reports(patient_id)

        if not reports:
            print(f"[ERROR] No reports found for patient: {patient_id}")
            return jsonify({
                "success": False,
                "error": "Patient not found"
            }), 404

        print(f"[MAIN] Successfully fetched reports for patient: {patient_id}")
        
        enhanced_baseline = transform_reports_to_baseline(reports)
        form_data = transform_baseline_to_form_data(enhanced_baseline)

        return jsonify({
            "success": True,
            "patient_id": patient_id,
            "enhanced_baseline": enhanced_baseline,
            "form_data": form_data,
            "raw_reports": reports
        })

    except Exception as e:
        print(f"[ERROR] Error fetching patient reports: {str(e)}")
        traceback.print_exc()
        return jsonify({
            "success": False,
            "error": f"Failed to fetch patient reports: {str(e)}"
        }), 500

@app.route('/api/external/patient/<patient_id>/lifestyle-info', methods=['GET'])
def get_patient_lifestyle_info(patient_id):
    """Proxy endpoint to fetch lifestyle information from FastAPI backend"""
    try:
        import requests
        from app.config import API_PORT_8000_BASE

        print(f"[MAIN] Fetching lifestyle info for patient: {patient_id}")

        # Fetch from FastAPI backend
        url = f"{API_PORT_8000_BASE}{api_path(f'lifestyle-info/{patient_id}')}"
        response = requests.get(url, verify=False, timeout=10)

        if response.status_code == 404:
            print(f"[MAIN] No lifestyle info found for patient: {patient_id}")
            return jsonify({
                "success": False,
                "error": "No lifestyle information found"
            }), 404

        if response.status_code != 200:
            raise Exception(f"FastAPI returned status {response.status_code}")

        lifestyle_data = response.json()
        print(f"[MAIN] Successfully fetched lifestyle info for patient: {patient_id}")

        return jsonify(lifestyle_data), 200

    except Exception as e:
        print(f"[ERROR] Error fetching lifestyle info: {str(e)}")
        return jsonify({
            "success": False,
            "error": f"Failed to fetch lifestyle information: {str(e)}"
        }), 500

@app.route('/api/external/patient/<patient_id>/body-metrics/latest', methods=['GET'])
def get_patient_body_metrics(patient_id):
    """Proxy endpoint to fetch latest body metrics from FastAPI backend"""
    try:
        import requests
        from app.config import API_PORT_8000_BASE, api_path

        print(f"[MAIN] Fetching body metrics for patient: {patient_id}")

        # Fetch from FastAPI backend
        url = f"{API_PORT_8000_BASE}{api_path(f'body-metrics/{patient_id}/latest')}"
        response = requests.get(url, verify=False, timeout=10)

        if response.status_code == 404:
            print(f"[MAIN] No body metrics found for patient: {patient_id}")
            return jsonify({
                "success": False,
                "error": "No body metrics found"
            }), 404

        if response.status_code != 200:
            raise Exception(f"FastAPI returned status {response.status_code}")

        body_metrics = response.json()
        print(f"[MAIN] Successfully fetched body metrics for patient: {patient_id}")

        return jsonify(body_metrics), 200

    except Exception as e:
        print(f"[ERROR] Error fetching body metrics: {str(e)}")
        return jsonify({
            "success": False,
            "error": f"Failed to fetch body metrics: {str(e)}"
        }), 500

@app.route('/api/external/patient/<patient_id>/protocol/check', methods=['GET'])
def check_patient_protocol(patient_id):
    try:
        print(f"[MAIN] Checking protocol for patient: {patient_id}")

        result = check_existing_protocol(patient_id)

        if result.get('exists'):
            print(f"[MAIN] Protocol exists for patient: {patient_id}")
        else:
            print(f"[MAIN] No protocol found for patient: {patient_id}")

        return jsonify({
            "success": True,
            "patient_id": patient_id,
            **result
        })

    except Exception as e:
        print(f"[ERROR] Error checking protocol: {str(e)}")
        traceback.print_exc()
        return jsonify({
            "success": False,
            "error": f"Failed to check protocol: {str(e)}"
        }), 500

@app.route('/api/policy/<policy_name>')
def get_policy_json(policy_name):
    try:
        policy_path = os.path.join('app', 'relationships', 'policies', f'{policy_name}.json')
        if not os.path.exists(policy_path):
            return jsonify({"error": "Policy not found"}), 404

        with open(policy_path, 'r', encoding='utf-8') as f:
            policy_data = json.load(f)

        return jsonify(policy_data)
    except Exception as e:
        print(f"[ERROR] Error loading policy {policy_name}: {str(e)}")
        return jsonify({"error": str(e)}), 500

# ===========================================
# CORE ENGINE ENDPOINTS
# ===========================================

@app.route("/compute_now", methods=['POST'])
def compute_now_endpoint():
    try:
        data = request.get_json(force=True)
        
        if 'cgm_samples' not in data or not data['cgm_samples']:
            return jsonify({"error": "CGM samples are required"}), 400
        
        result = compute_now(
            cgm_samples=data['cgm_samples'],
            meals=data.get('meals'),
            activities=data.get('activities'),
            labs=data.get('labs', {}),
            body=data.get('body', {})
        )
        
        return jsonify(result)
        
    except Exception as e:
        print(f"[ERROR] Error in compute_now: {str(e)}")
        print(traceback.format_exc())
        return jsonify({
            "error": "Failed to process current state",
            "details": str(e)
        }), 500

@app.route("/score", methods=['POST'])
def score_endpoint():
    try:
        data = request.get_json(force=True)
        
        required_fields = ['now', 'interim', 'final', 'prp']
        for field in required_fields:
            if field not in data:
                return jsonify({"error": f"Missing required field: {field}"}), 400
        
        scoring_policy = get_policy("scoring")
        
        result = compute_scores(
            now=data['now'],
            interim=data['interim'], 
            final=data['final'],
            prp=data['prp'],
            scoring_policy=scoring_policy
        )
        
        return jsonify(result)
        
    except Exception as e:
        print(f"[ERROR] Error in scoring: {str(e)}")
        print(traceback.format_exc())
        return jsonify({
            "error": "Failed to calculate scores",
            "details": str(e)
        }), 500

# ===========================================
# PROTOCOL GENERATION ENDPOINTS
# ===========================================

@app.route("/protocol/generate_complete", methods=['POST'])
def generate_complete_protocol_endpoint():
    try:
        data = request.get_json(force=True)
        
        required_fields = ["enhanced_baseline", "doctor_decisions", "program_config"]
        for field in required_fields:
            if field not in data:
                return jsonify({"error": f"Missing required field: {field}"}), 400
        
        enhanced_baseline = data["enhanced_baseline"]
        doctor_decisions = data["doctor_decisions"]
        program_config = data["program_config"]

        patient_name = enhanced_baseline["patient_profile"]["demographics"]["name"]
        patient_id = data.get("patient_id", patient_name.lower().replace(' ', '_'))
        print(f"[PROTOCOL] Generating protocol for: {patient_name} (ID: {patient_id})")

        if patient_id and "patient_id" not in enhanced_baseline["patient_profile"]["demographics"]:
            enhanced_baseline["patient_profile"]["demographics"]["patient_id"] = patient_id
            print(f"[DEBUG] Injected patient_id into demographics: {patient_id}")

        complete_protocol = generate_complete_protocol(
            enhanced_baseline,
            doctor_decisions,
            program_config
        )
        
        weekly_progression = calculate_weekly_progression(
            enhanced_baseline,
            doctor_decisions, 
            program_config,
            complete_protocol.get("macroTargets", {})
        )
        
        if patient_name not in patient_database:
            patient_database[patient_name] = {
                'name': patient_name,
                'created_at': datetime.datetime.now().isoformat(),
                'protocols': [],
                'progress_updates': []
            }
        
        protocol_entry = {
            'generated_at': datetime.datetime.now().isoformat(),
            'enhanced_baseline': enhanced_baseline,
            'protocol': complete_protocol,
            'weekly_progression': weekly_progression,
            'doctor_decisions': doctor_decisions,
            'program_config': program_config
        }
        
        patient_database[patient_name]['protocols'].append(protocol_entry)
        patient_database[patient_name]['last_updated'] = datetime.datetime.now().isoformat()
        save_patient_database()

        # NOTE: JSON file saving disabled - protocols now saved directly to database
        # timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        # os.makedirs('protocols', exist_ok=True)
        # os.makedirs('weekly_targets', exist_ok=True)
        # protocol_filename = f"protocols/{patient_id}_protocol_{timestamp}.json"
        # with open(protocol_filename, 'w', encoding='utf-8') as f:
        #     json.dump(complete_protocol, f, indent=2, ensure_ascii=False)
        # print(f"[PROTOCOL] Protocol JSON saved to: {protocol_filename}")
        # weekly_filename = f"weekly_targets/{patient_id}_weekly_targets_{timestamp}.json"
        # with open(weekly_filename, 'w', encoding='utf-8') as f:
        #     json.dump(weekly_progression, f, indent=2, ensure_ascii=False)
        # print(f"[PROTOCOL] Weekly targets JSON saved to: {weekly_filename}")

        try:
            protocol_success = post_protocol_to_external_api(patient_id, complete_protocol)
            if protocol_success:
                print(f"[PROTOCOL] Successfully posted protocol to external API")

            weekly_success = post_weekly_targets_to_external_api(patient_id, weekly_progression)
            if weekly_success:
                print(f"[PROTOCOL] Successfully posted weekly targets to external API")

        except Exception as e:
            print(f"[WARNING] Failed to post to external API: {e}")

        print(f"[PROTOCOL] Protocol saved for patient: {patient_name}")
        
        return jsonify({
            "success": True,
            "protocol": complete_protocol,
            "weekly_progression": weekly_progression,
            "generated_at": datetime.datetime.now().isoformat()
        })
        
    except Exception as e:
        print(f"[ERROR] Error generating complete protocol: {str(e)}")
        print(traceback.format_exc())
        return jsonify({
            "error": "Failed to generate protocol",
            "details": str(e)
        }), 500
    
@app.route('/protocol/preview_params', methods=['POST'])
def preview_protocol_params():
    """
    Step 4 Preview: Compute TDEE and Adjusted Intake based on partial config.
    Expects: enhanced_baseline (from patient), deficit_kcal, program_intensity.
    Returns: TDEE, adjusted_intake, safe_range for form display.
    """
    try:
        data = request.json
        enhanced_baseline = data.get('enhanced_baseline')  # From Step 3/ patient reports
        deficit_kcal = data.get('deficit_kcal', -600)  # From form input
        program_intensity = data.get('program_intensity', 'intensive')  # From program type

        if not enhanced_baseline:
            return jsonify({"error": "Missing patient baseline"}), 400

        # Call macro calc for preview (safe; doesn't generate full protocol)
        macro_preview = calculate_protocol_macros(
            enhanced_baseline,
            deficit_kcal,
            program_intensity
        )

        # Extract key previews
        safe_range = calculate_safe_deficit_range(enhanced_baseline['patient_profile'])
        recommended = get_recommended_deficit(enhanced_baseline['patient_profile'], 12)['recommended_deficit']  # Assume 12 weeks

        return jsonify({
            "success": True,
            "preview": {
                "tdee_kcal": macro_preview['tdee'],
                "adjusted_intake_kcal": macro_preview['total_calories'],
                "deficit_kcal": macro_preview['deficit_kcal'],
                "safe_range": {"min": safe_range[0], "max": safe_range[1]},
                "recommended_deficit": recommended
            },
            "validation": macro_preview['validation']
        })
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    except Exception as e:
        return jsonify({"error": "Preview calculation failed"}), 500

@app.route("/protocol/calculate_deficit_recommendations", methods=['POST'])
def calculate_deficit_recommendations():
    try:
        data = request.get_json(force=True)
        
        if "patient_profile" not in data:
            return jsonify({"error": "Missing patient_profile"}), 400
        
        patient_profile = data["patient_profile"]
        program_duration = data.get("program_duration_weeks", 12)
        
        min_deficit, max_deficit = calculate_safe_deficit_range(patient_profile)
        recommendations = get_recommended_deficit(patient_profile, program_duration)
        
        return jsonify({
            "safe_range": {
                "min_deficit": min_deficit,
                "max_deficit": max_deficit
            },
            "recommended": recommendations,
            "calculated_at": datetime.datetime.now().isoformat()
        })
        
    except Exception as e:
        print(f"[ERROR] Error calculating deficit recommendations: {str(e)}")
        return jsonify({
            "error": "Failed to calculate recommendations", 
            "details": str(e)
        }), 500

@app.route("/protocol/analyze_supplements", methods=['POST'])
def analyze_supplements_endpoint():
    try:
        data = request.get_json(force=True)
        
        if "enhanced_baseline" not in data:
            return jsonify({"error": "Missing enhanced_baseline"}), 400
        
        enhanced_baseline = data["enhanced_baseline"]
        supplement_recommendations = analyze_supplement_needs(enhanced_baseline)
        
        return jsonify({
            "supplement_recommendations": supplement_recommendations,
            "analyzed_at": datetime.datetime.now().isoformat()
        })
        
    except Exception as e:
        print(f"[ERROR] Error analyzing supplements: {str(e)}")
        return jsonify({
            "error": "Failed to analyze supplements",
            "details": str(e)
        }), 500

# ===========================================
# PROTOCOL VALIDATION ENDPOINT (IMPORTANT!)
# ===========================================

@app.route("/protocol/validate_baseline", methods=['POST'])
def validate_enhanced_baseline():
    """Validate enhanced baseline data before protocol generation"""
    try:
        data = request.get_json(force=True)
        
        if "enhanced_baseline" not in data:
            return jsonify({"error": "Missing enhanced_baseline"}), 400
        
        enhanced_baseline = data["enhanced_baseline"]
        validation_results = validate_baseline_data(enhanced_baseline)
        
        return jsonify({
            "valid": validation_results["valid"],
            "errors": validation_results.get("errors", []),
            "warnings": validation_results.get("warnings", []),
            "suggestions": validation_results.get("suggestions", [])
        })
        
    except Exception as e:
        print(f"[ERROR] Error validating baseline: {str(e)}")
        return jsonify({
            "error": "Validation failed",
            "details": str(e)
        }), 500

# ===========================================
# PATIENT MANAGEMENT ENDPOINTS
# ===========================================

@app.route("/protocol/patient_protocols/<patient_name>", methods=['GET'])
def get_patient_protocols(patient_name):
    try:
        if patient_name not in patient_database:
            return jsonify({"error": "Patient not found"}), 404
        
        patient_data = patient_database[patient_name]
        protocols = patient_data.get('protocols', [])
        progress_updates = patient_data.get('progress_updates', [])
        
        return jsonify({
            "patient_name": patient_name,
            "protocols": protocols,
            "progress_updates": progress_updates,
            "protocol_count": len(protocols),
            "last_update": protocols[-1]['generated_at'] if protocols else None
        })
        
    except Exception as e:
        print(f"[ERROR] Error retrieving patient protocols: {str(e)}")
        return jsonify({
            "error": "Failed to retrieve protocols",
            "details": str(e)
        }), 500

@app.route("/protocol/statistics", methods=['GET'])
def get_protocol_statistics():
    try:
        total_patients = len(patient_database)
        patients_with_protocols = sum(1 for p in patient_database.values() if p.get('protocols'))
        total_protocols = sum(len(p.get('protocols', [])) for p in patient_database.values())
        
        stats = {
            'total_patients': total_patients,
            'patients_with_protocols': patients_with_protocols,
            'total_protocols_generated': total_protocols,
            'protocol_generation_rate': f"{patients_with_protocols}/{total_patients}" if total_patients > 0 else "0/0",
            'server_status': 'operational',
            'last_updated': datetime.datetime.now().isoformat()
        }
        
        return jsonify(stats)
        
    except Exception as e:
        return jsonify({
            'error': 'Failed to generate statistics',
            'details': str(e)
        }), 500

# ===========================================
# PROTOCOL SAVE/PUBLISH ENDPOINTS
# ===========================================

@app.route("/api/patients/<patient_id>/protocol/save", methods=['POST'])
def save_patient_protocol(patient_id):
    try:
        data = request.get_json(force=True)
        protocol_data = data.get('protocol')

        if not protocol_data:
            return jsonify({
                "success": False,
                "error": "Protocol data is required"
            }), 400

        success = post_protocol_to_external_api(patient_id, protocol_data)

        if not success:
            return jsonify({
                "success": False,
                "error": "Failed to publish protocol to external API"
            }), 500

        print(f"[PROTOCOL] Protocol published to external API for patient: {patient_id}")

        return jsonify({
            "success": True,
            "message": "Protocol published successfully"
        })

    except Exception as e:
        print(f"[ERROR] Error publishing protocol: {str(e)}")
        traceback.print_exc()
        return jsonify({
            "success": False,
            "error": "Failed to publish protocol",
            "details": str(e)
        }), 500

@app.route("/api/patient/<patient_id>/weekly-targets/save", methods=['POST'])
def save_patient_weekly_targets(patient_id):
    try:
        data = request.get_json(force=True)
        weekly_data = data.get('weekly_targets')

        if not weekly_data:
            return jsonify({
                "success": False,
                "error": "Weekly targets data is required"
            }), 400

        success = post_weekly_targets_to_external_api(patient_id, weekly_data)

        if not success:
            return jsonify({
                "success": False,
                "error": "Failed to publish weekly targets to external API"
            }), 500

        print(f"[PROTOCOL] Weekly targets published to external API for patient: {patient_id}")

        return jsonify({
            "success": True,
            "message": "Weekly targets published successfully"
        })

    except Exception as e:
        print(f"[ERROR] Error publishing weekly targets: {str(e)}")
        traceback.print_exc()
        return jsonify({
            "success": False,
            "error": "Failed to publish weekly targets",
            "details": str(e)
        }), 500

# ===========================================
# ERROR HANDLERS
# ===========================================

@app.errorhandler(404)
def handle_404(e):
    return jsonify({
        "error": "Endpoint not found", 
        "available_endpoints": [
            "GET /",
            "GET /list_patients",
            "GET /api/external/patients",
            "GET /api/external/patient/<patient_id>/reports",
            "GET /api/external/patient/<patient_id>/protocol/check",
            "POST /compute_now",
            "POST /score",
            "POST /protocol/generate_complete",
            "POST /protocol/calculate_deficit_recommendations", 
            "POST /protocol/analyze_supplements",
            "POST /protocol/validate_baseline",
            "POST /protocol/update_progression",
            "GET /protocol/patient_protocols/<patient_name>",
            "GET /protocol/statistics",
            "POST /api/patients/<patient_id>/protocol/save",
            "POST /api/patient/<patient_id>/weekly-targets/save"
        ]
    }), 404

@app.errorhandler(500)
def handle_500(e):
    return jsonify({
        "error": "Internal server error", 
        "message": "Please check server logs for details"
    }), 500

@app.errorhandler(Exception)
def handle_exception(e):
    print(f"[ERROR] Unhandled exception: {str(e)}")
    print(traceback.format_exc())
    return jsonify({
        "error": "Unexpected error occurred",
        "details": str(e)
    }), 500

# ===========================================
# HELPER FUNCTIONS
# ===========================================

def validate_baseline_data(enhanced_baseline):
    """Validate enhanced baseline data structure and values"""
    validation_results = {"valid": True, "errors": [], "warnings": [], "suggestions": []}
    
    try:
        required_sections = ['patient_profile']
        for section in required_sections:
            if section not in enhanced_baseline:
                validation_results["errors"].append(f"Missing required section: {section}")
                validation_results["valid"] = False
        
        if not validation_results["valid"]:
            return validation_results
        
        patient_profile = enhanced_baseline['patient_profile']
        
        if 'demographics' not in patient_profile:
            validation_results["errors"].append("Missing demographics section")
            validation_results["valid"] = False
        else:
            demographics = patient_profile['demographics']
            required_demo_fields = ['name', 'age', 'weight_kg']
            for field in required_demo_fields:
                if field not in demographics:
                    validation_results["errors"].append(f"Missing demographic field: {field}")
                    validation_results["valid"] = False
        
        if 'metabolic_baseline' not in patient_profile:
            validation_results["errors"].append("Missing metabolic_baseline section")
            validation_results["valid"] = False
        else:
            metabolic = patient_profile['metabolic_baseline']
            required_metabolic_fields = ['hba1c_pct']
            for field in required_metabolic_fields:
                if field not in metabolic:
                    validation_results["errors"].append(f"Missing metabolic field: {field}")
                    validation_results["valid"] = False
            
            if 'hba1c_pct' in metabolic:
                hba1c = metabolic['hba1c_pct']
                if hba1c < 4.0 or hba1c > 15.0:
                    validation_results["warnings"].append(f"HbA1c {hba1c}% is outside typical range (4-15%)")
        
        if 'lifestyle_constraints' not in patient_profile:
            validation_results["warnings"].append("Missing lifestyle_constraints - using defaults")
        
        if 'bodyfat_pct' not in patient_profile.get('metabolic_baseline', {}):
            validation_results["suggestions"].append("Body fat percentage not provided - will use estimated value")
        
        if 'cultural_food_preference' not in patient_profile.get('lifestyle_constraints', {}):
            validation_results["suggestions"].append("Cultural food preference not specified - using default options")
        
    except Exception as e:
        validation_results["errors"].append(f"Validation error: {str(e)}")
        validation_results["valid"] = False
    
    return validation_results

# ===========================================
# APPLICATION STARTUP
# ===========================================

def initialize_app():
    print("[INIT] Initializing Metabolic Twin Server...")
    
    load_patient_database()
    
    critical_dirs = [
        'app/engines',
        'app/relationships/bands',
        'app/relationships/curves', 
        'app/relationships/formulas',
        'app/relationships/policies',
        'app/relationships/targets',
        'static',
        'templates'
    ]
    
    for dir_path in critical_dirs:
        if not os.path.exists(dir_path):
            print(f"[WARNING] Directory {dir_path} does not exist")
    
    print("[INIT] Server initialization complete")

if __name__ == '__main__':
    initialize_app()

    print("[START] Starting Metabolic Twin Server on http://localhost:5001")
    app.run(debug=True, host='0.0.0.0', port=5001)
