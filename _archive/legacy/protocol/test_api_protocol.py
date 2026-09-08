"""
Test protocol generation via API for patient 132
"""
import requests
import json

# Sample enhanced baseline for patient 132 (Rayudu Dhananjaya)
test_data = {
    "patient_id": "132",
    "enhanced_baseline": {
        "patient_profile": {
            "demographics": {
                "name": "Rayudu Dhananjaya",
                "age": 54,
                "gender": "male",
                "height_cm": 175,
                "weight_kg": 85,
                "patient_id": "132"  # Important: CGM scoring needs this
            },
            "metabolic_baseline": {
                "hba1c_pct": 8.2,
                "fbg_mgdl": 156,
                "tg_mg_dl": 180,
                "hdl_mg_dl": 40,
                "ldl_mg_dl": 140,
                "bodyfat_pct": 32.5,
                "egfr": 85,
                "creatinine_mg_dl": 1.0
            },
            "lifestyle_constraints": {
                "wake_time": "06:00",
                "sleep_time": "22:00",
                "work_schedule": "09:00-18:00",
                "cultural_food_preference": "north_indian_non_vegetarian",
                "activity_level": "light"
            },
            "medical_history": {
                "current_medications": [],
                "current_supplements": []
            }
        }
    },
    "doctor_decisions": {
        "selected_intervention": "comprehensive",
        "selected_duration": 24,
        "macro_distribution": {
            "carbs": 40,
            "protein": 30,
            "fat": 30
        }
    },
    "program_config": {
        "duration_weeks": 24,
        "target_weight_loss_kg": 12
    }
}

print("=" * 70)
print("Testing Protocol Generation with CGM Integration")
print("=" * 70)
print(f"Patient: Rayudu Dhananjaya (ID: 132)")
print(f"Expected Progress: 52.1% (from CGM scoring)")
print(f"Old Progress: 15% (from HbA1c logic)")
print("=" * 70)

try:
    # Call the API
    response = requests.post(
        "http://localhost:5000/protocol/generate_complete",
        json=test_data,
        timeout=60
    )

    if response.status_code == 200:
        result = response.json()

        if result.get("success"):
            protocol = result.get("protocol", {})
            patient_info = protocol.get("patient", {})
            progress = patient_info.get("progressPercentage")

            print(f"\n✅ SUCCESS!")
            print(f"\nPatient Info:")
            print(f"  Name: {patient_info.get('name')}")
            print(f"  Age: {patient_info.get('age')}")
            print(f"  Current Phase: {patient_info.get('currentPhase')}")
            print(f"\n🎯 Progress Percentage: {progress}%")

            if progress == 52.1:
                print(f"  ✅ CORRECT! Using CGM scoring (52.1%)")
            elif progress == 15:
                print(f"  ❌ WRONG! Still using old HbA1c logic (15%)")
            else:
                print(f"  ⚠️  Unexpected value: {progress}%")

        else:
            print(f"\n❌ API returned error:")
            print(json.dumps(result, indent=2))
    else:
        print(f"\n❌ HTTP Error {response.status_code}")
        print(response.text[:500])

except Exception as e:
    print(f"\n❌ Error: {str(e)}")

print("\n" + "=" * 70)
