from __future__ import annotations

import logging
import sys
import tempfile
import uuid
from datetime import datetime, timezone

from botocore.exceptions import ClientError
from fastapi import APIRouter, BackgroundTasks, Depends, File, UploadFile
from starlette.concurrency import run_in_threadpool
from starlette.status import HTTP_201_CREATED

_food_worker_path = '/opt/healthsync'
if _food_worker_path not in sys.path:
    sys.path.insert(0, _food_worker_path)

from food_worker.worker import process_user_meals

logger = logging.getLogger(__name__)

from ..cognito_auth import Actor
from ..constants import api_path
from ..core.s3 import build_s3_url, head_object, upload_fileobj
from ..exceptions import AuthorizationError, ExternalAPIError, HealthSyncError, NotFoundError, PayloadTooLargeError
from ..repositories import NutritionRepository, UserRepository
from ..settings import settings
from ..utils.file_validation import MAX_FILE_SIZE_BYTES, get_file_extension, validate_food_image
from .deps import get_actor, get_nutrition_repo, get_user_repo

router = APIRouter(prefix=api_path("s3"), tags=["s3"])


async def _copy_upload_with_limit(file: UploadFile) -> tuple[tempfile.SpooledTemporaryFile, int]:
    size = 0
    tmp = tempfile.SpooledTemporaryFile(max_size=MAX_FILE_SIZE_BYTES, mode="w+b")
    try:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_FILE_SIZE_BYTES:
                raise PayloadTooLargeError(
                    f"File too large. Maximum size: {MAX_FILE_SIZE_BYTES // (1024 * 1024)}MB"
                )
            tmp.write(chunk)
        tmp.seek(0)
        return tmp, size
    except Exception:
        tmp.close()
        raise


async def _run_meal_processing(user_id: str) -> None:
    logger.info("Triggering immediate meal processing for user %s", user_id)
    await run_in_threadpool(process_user_meals, int(user_id))


@router.post("/upload", status_code=HTTP_201_CREATED)
async def upload_file(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    actor: Actor = Depends(get_actor),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    user_repo: UserRepository = Depends(get_user_repo),
):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    x_user_id = actor.id
    try:
        validate_food_image(file)
        upload_stream, file_size = await _copy_upload_with_limit(file)

        timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        file_uuid = str(uuid.uuid4())[:8]
        file_ext = get_file_extension(file.filename)
        unique_filename = f"{x_user_id}_{timestamp}_{file_uuid}{file_ext}"

        s3_key = f"food_log/{x_user_id}/{unique_filename}"

        await run_in_threadpool(
            upload_fileobj,
            upload_stream, s3_key, file.content_type or "image/jpeg",
        )
        upload_stream.close()

        url = build_s3_url(s3_key)

        await user_repo.ensure_user(x_user_id)

        await nutrition_repo.insert_food_log(
            user_id=int(x_user_id), original_filename=file.filename,
            s3_key=s3_key, s3_url=url, file_size=file_size, content_type=file.content_type,
        )

        background_tasks.add_task(_run_meal_processing, x_user_id)

        return {"message": "File uploaded successfully", "filename": unique_filename, "url": url}

    except HealthSyncError:
        raise
    except ClientError as e:
        logger.exception("S3 upload failed")
        raise ExternalAPIError(f"S3 upload failed: {e}")
    except Exception:
        raise


@router.get("/download-url")
async def get_download_url(filename: str, actor: Actor = Depends(get_actor)):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    try:
        if not filename.startswith(f"food_log/{actor.id}/") or ".." in filename:
            raise NotFoundError("File not found")
        url = build_s3_url(filename)
        await run_in_threadpool(head_object, filename)
        return {"filename": filename, "url": url}
    except ClientError as e:
        if e.response['Error']['Code'] == "404":
            raise NotFoundError("File not found")
        raise ExternalAPIError(str(e))


@router.get("/orphaned-uploads")
async def get_orphaned_uploads(
    actor: Actor = Depends(get_actor),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    hours_old: int = 24,
):
    if actor.kind != "patient":
        raise AuthorizationError("This action is only available to the patient's own account")
    orphaned = await nutrition_repo.get_orphaned_food_logs(user_id=actor.id, hours_old=hours_old)
    return {"count": len(orphaned), "orphaned": orphaned}
