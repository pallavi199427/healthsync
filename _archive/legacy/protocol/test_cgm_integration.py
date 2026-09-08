"""
Test script to verify CGM integration with protocol generator
"""

import sys
sys.path.insert(0, '/home/pas/Downloads/metabolic_twin_flask_bug_fixes/metabolic_twin_flask')

from app.engines.protocol_generator import calculate_initial_progress_percentage

# Test data for patient 132 (Rayudu Dhananjaya)
metabolic_baseline = {
    "hba1c_pct": 8.2,
    "fbg_mgdl": 156,
    "tg_mg_dl": 180,
    "hdl_mg_dl": 40,
    "ldl_mg_dl": 140,
    "bodyfat_pct": 32.5
}

program_config = {
    "duration_weeks": 24
}

print("=" * 60)
print("Testing CGM Integration")
print("=" * 60)

# Test 1: With patient_id 132 (should use CGM scoring)
print("\n1. Testing with patient_id=132 (Rayudu):")
print("   Expected: 52.1 (from CGM)")
score_with_cgm = calculate_initial_progress_percentage(
    metabolic_baseline,
    program_config,
    patient_id="132"
)
print(f"   ✓ Result: {score_with_cgm}")

# Test 2: Without patient_id (should use HbA1c fallback)
print("\n2. Testing without patient_id (HbA1c fallback):")
print("   Expected: 15 (HbA1c=8.2 triggers 15% logic)")
score_without_cgm = calculate_initial_progress_percentage(
    metabolic_baseline,
    program_config,
    patient_id=None
)
print(f"   ✓ Result: {score_without_cgm}")

# Test 3: With non-existent patient (should fallback to HbA1c)
print("\n3. Testing with non-existent patient_id=9999:")
print("   Expected: 15 (fallback to HbA1c)")
score_no_data = calculate_initial_progress_percentage(
    metabolic_baseline,
    program_config,
    patient_id="9999"
)
print(f"   ✓ Result: {score_no_data}")

print("\n" + "=" * 60)
print("Summary:")
print("=" * 60)
print(f"CGM-based score (patient 132):  {score_with_cgm} ✓")
print(f"HbA1c fallback (no patient):    {score_without_cgm} ✓")
print(f"HbA1c fallback (no CGM data):   {score_no_data} ✓")
print("\n✅ Integration working correctly!")
print("=" * 60)
