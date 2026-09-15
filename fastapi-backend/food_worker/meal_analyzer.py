"""
Meal analysis module using OpenAI API
Provides functions to analyze meal photos and extract nutritional information
"""
import os
import json
import base64
import re
import logging
from food_worker.prompt import UNIFIED_MEAL_ANALYSIS_PROMPT
from food_worker.api_client import get_openai_client, get_openai_model_name

logger = logging.getLogger(__name__)


def analyze_meal_photo_openai(image_path: str) -> dict:
    """
    Analyze meal photo using OpenAI Vision API with unified prompt.

    Args:
        image_path (str): Path to the meal image

    Returns:
        dict: Structured analysis result or error
    """
    logger.info(f"Starting OpenAI analysis for: {image_path}")

    try:
        if not os.path.exists(image_path):
            return {"error": f"OpenAI: Image file not found at '{image_path}'.", "service": "OpenAI"}

        # Encode image to base64
        with open(image_path, "rb") as image_file:
            base64_image = base64.b64encode(image_file.read()).decode("utf-8")

        # Resolved lazily (not at module import time) so importing this module
        # doesn't hard-fail when OPENAI_API_KEY isn't configured.
        openai_client = get_openai_client()
        OPENAI_MODEL_NAME = get_openai_model_name()

        logger.info(f"🔄 Analyzing with OpenAI {OPENAI_MODEL_NAME} API...")

        # Make API call with unified prompt
        response = openai_client.chat.completions.create(
            model=OPENAI_MODEL_NAME,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": UNIFIED_MEAL_ANALYSIS_PROMPT
                        },
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:image/jpeg;base64,{base64_image}",
                                "detail": "high"
                            }
                        }
                    ]
                }
            ],
            temperature=0.1,  # Very low for consistent, factual responses
            max_tokens=2500
        )

        content = response.choices[0].message.content.strip()
        logger.info("Received response from OpenAI")

        # Parse JSON response
        try:
            # Try direct parsing first
            analysis = json.loads(content)
        except json.JSONDecodeError:
            # Extract JSON from mixed content
            json_match = re.search(r'```json\s*(.*?)\s*```', content, re.DOTALL)
            if not json_match:
                json_match = re.search(r'{.*}', content, re.DOTALL)

            if json_match:
                try:
                    json_content = json_match.group(1) if json_match.groups() else json_match.group(0)
                    analysis = json.loads(json_content)
                except json.JSONDecodeError as e:
                    return {
                        "error": f"OpenAI: JSON parsing failed - {str(e)}",
                        "raw_response": content[:500],
                        "service": "OpenAI"
                    }
            else:
                return {
                    "error": "OpenAI: No valid JSON found in response",
                    "raw_response": content[:500],
                    "service": "OpenAI"
                }

        analysis["service"] = "OpenAI"
        logger.info("✅ Successfully parsed OpenAI response")
        return analysis

    except Exception as e:
        logger.error(f"OpenAI API error: {e}")
        return {"error": f"OpenAI: API call failed - {str(e)}", "service": "OpenAI"}
