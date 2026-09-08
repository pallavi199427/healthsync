"""
CGM Clinical Scoring Helper
Integrates external CGM scoring system to calculate patient progress
"""

import logging
import subprocess
import sys
import os
from pathlib import Path

logger = logging.getLogger(__name__)


def get_cgm_clinical_score(patient_id):
    """
    Call external CGM scoring script and return overall_score

    Args:
        patient_id: Patient ID (string or int)

    Returns:
        float: Overall clinical score (0-100) or None if failed
    """
    if not patient_id:
        return None

    # Path to external CGM scoring script
    cgm_script_path = "/home/pas/Downloads/cgm-to-cgm-progress-monitoring-v1-main/get_clinical_score_ultra.py"

    # Check if script exists
    if not os.path.exists(cgm_script_path):
        logger.warning(f"CGM scoring script not found at {cgm_script_path}")
        return None

    try:
        # Call the external script
        cmd = [
            sys.executable,  # Use same Python interpreter
            cgm_script_path,
            "--user_id", str(patient_id),
            "--brief"
        ]

        # Change to CGM script directory for proper imports
        cgm_dir = os.path.dirname(cgm_script_path)

        # Execute with timeout
        result = subprocess.run(
            cmd,
            cwd=cgm_dir,
            capture_output=True,
            text=True,
            timeout=30
        )

        # Parse output - the script prints: "🎯 OVERALL CLINICAL SCORE: 52.1%"
        if result.returncode == 0:
            output = result.stdout

            # Extract score from output
            for line in output.split('\n'):
                if 'OVERALL CLINICAL SCORE:' in line:
                    # Extract number before '%'
                    score_str = line.split(':')[1].strip().replace('%', '').split()[0]
                    score = float(score_str)
                    logger.debug(f"CGM Clinical Score for patient {patient_id}: {score}%")
                    return score

            logger.warning(f"Could not parse CGM score from output for patient {patient_id}")
            return None
        else:
            logger.warning(f"CGM scoring script failed for patient {patient_id}")
            if result.stderr:
                logger.warning(f"Error: {result.stderr[:200]}")
            return None

    except subprocess.TimeoutExpired:
        logger.warning(f"CGM scoring script timed out for patient {patient_id}")
        return None
    except Exception as e:
        logger.warning(f"Error calling CGM scoring script for patient {patient_id}: {str(e)}")
        return None


def get_cgm_score_with_metadata(patient_id):
    """
    Call external CGM scoring script and return full metadata

    Args:
        patient_id: Patient ID (string or int)

    Returns:
        dict: Contains score, grade, freshness, etc. or None if failed
    """
    if not patient_id:
        return None

    cgm_script_path = "/home/pas/Downloads/cgm-to-cgm-progress-monitoring-v1-main/get_clinical_score_ultra.py"

    if not os.path.exists(cgm_script_path):
        return None

    try:
        cmd = [
            sys.executable,
            cgm_script_path,
            "--user_id", str(patient_id),
            "--brief"
        ]

        cgm_dir = os.path.dirname(cgm_script_path)

        result = subprocess.run(
            cmd,
            cwd=cgm_dir,
            capture_output=True,
            text=True,
            timeout=30
        )

        if result.returncode == 0:
            output = result.stdout
            metadata = {}

            # Parse all available information
            for line in output.split('\n'):
                if 'OVERALL CLINICAL SCORE:' in line:
                    score_str = line.split(':')[1].strip().replace('%', '').split()[0]
                    metadata['score'] = float(score_str)
                elif 'Grade:' in line:
                    grade = line.split('Grade:')[1].strip()
                    metadata['grade'] = grade
                elif 'Data Status:' in line:
                    # Extract freshness (e.g., "RECENT (1 days old)")
                    status_part = line.split('Data Status:')[1].strip()
                    metadata['freshness'] = status_part

            if metadata.get('score') is not None:
                return metadata

        return None

    except Exception as e:
        logger.warning(f"Error getting CGM metadata for patient {patient_id}: {str(e)}")
        return None
