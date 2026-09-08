from __future__ import annotations

from functools import lru_cache

import boto3
from botocore.exceptions import ClientError

from ..settings import settings


@lru_cache(maxsize=1)
def get_s3_client():
    return boto3.client(
        "s3",
        region_name=settings.AWS_REGION,
    )


def build_s3_url(s3_key: str) -> str:
    return (
        f"https://{settings.S3_BUCKET_NAME}"
        f".s3.{settings.AWS_REGION}"
        f".amazonaws.com/{s3_key}"
    )


def upload_fileobj(file_obj, s3_key: str, content_type: str) -> str:
    """Upload a file-like object to S3. Returns the public URL."""
    get_s3_client().upload_fileobj(
        file_obj,
        settings.S3_BUCKET_NAME,
        s3_key,
        ExtraArgs={"ContentType": content_type},
    )
    return build_s3_url(s3_key)


def head_object(s3_key: str) -> dict:
    return get_s3_client().head_object(Bucket=settings.S3_BUCKET_NAME, Key=s3_key)


def delete_object(s3_key: str) -> None:
    get_s3_client().delete_object(Bucket=settings.S3_BUCKET_NAME, Key=s3_key)
