"""
File validation utilities for S3 uploads.
"""
from fastapi import UploadFile
from typing import Set
from pathlib import PurePath

from ..exceptions import PayloadTooLargeError, UnsupportedMediaTypeError

# Allowed file types for food photos
ALLOWED_CONTENT_TYPES: Set[str] = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/heic",
    "image/heif",
    "image/webp",
}

ALLOWED_EXTENSIONS: Set[str] = {
    ".jpg",
    ".jpeg",
    ".png",
    ".heic",
    ".heif",
    ".webp",
}

# Max file size: 10MB
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB


def validate_food_image(file: UploadFile) -> None:
    """
    Validate uploaded food photo.

    Args:
        file: UploadFile object from FastAPI

    Raises:
        HealthSyncError: If file fails validation
    """
    # Check content type
    if file.content_type not in ALLOWED_CONTENT_TYPES:
        raise UnsupportedMediaTypeError(
            f"Invalid file type. Allowed types: {', '.join(ALLOWED_CONTENT_TYPES)}"
        )

    # Check file extension
    if file.filename:
        file_ext = "." + file.filename.lower().split(".")[-1] if "." in file.filename else ""
        if file_ext not in ALLOWED_EXTENSIONS:
            raise UnsupportedMediaTypeError(
                f"Invalid file extension. Allowed: {', '.join(ALLOWED_EXTENSIONS)}"
            )

    # Check file size (if available)
    if hasattr(file, 'size') and file.size:
        if file.size > MAX_FILE_SIZE_BYTES:
            raise PayloadTooLargeError(
                f"File too large. Maximum size: {MAX_FILE_SIZE_BYTES // (1024*1024)}MB"
            )


def get_file_extension(filename: str) -> str:
    """
    Extract file extension from filename.

    Args:
        filename: Original filename

    Returns:
        File extension with dot (e.g., ".jpg")
    """
    safe_name = PurePath(filename or "").name
    if not safe_name or "." not in safe_name:
        return ".jpg"  # Default extension

    ext = "." + safe_name.lower().split(".")[-1]

    # Map common variations
    if ext in [".jpeg"]:
        return ".jpg"
    if ext in [".heic", ".heif"]:
        return ".heic"

    return ext if ext in ALLOWED_EXTENSIONS else ".jpg"
