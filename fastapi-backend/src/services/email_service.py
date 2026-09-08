"""Email service for sending transactional emails, via Amazon SES."""
import logging
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from email.mime.base import MIMEBase
from email import encoders
from functools import lru_cache
from io import BytesIO

import boto3
from starlette.concurrency import run_in_threadpool

from ..settings import settings

logger = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def get_ses_client():
    return boto3.client("ses", region_name=settings.AWS_REGION)


def _send_via_ses_sync(subject: str, body: str, to: str) -> None:
    get_ses_client().send_email(
        Source=settings.FROM_EMAIL,
        Destination={"ToAddresses": [to]},
        Message={
            "Subject": {"Data": subject, "Charset": "UTF-8"},
            "Body": {"Html": {"Data": body, "Charset": "UTF-8"}},
        },
    )


def _send_raw_via_ses_sync(raw_message: bytes, to: str) -> None:
    get_ses_client().send_raw_email(
        Source=settings.FROM_EMAIL,
        Destinations=[to],
        RawMessage={"Data": raw_message},
    )


async def send_email(
    to: str,
    subject: str,
    body: str,
    attachment: BytesIO | None = None,
    attachment_filename: str | None = None,
) -> bool:
    """
    Send transactional email with optional PDF attachment, via Amazon SES.
    Returns True if sent successfully, False otherwise — never raises, so
    callers (e.g. signup, payment confirmation) don't need to guard against
    email delivery failing their own request.
    """
    try:
        if attachment and attachment_filename:
            # SES's simple send_email API has no attachment support — build a
            # MIME message and use send_raw_email instead.
            msg = MIMEMultipart("mixed")
            msg["Subject"] = subject
            msg["From"] = settings.FROM_EMAIL
            msg["To"] = to
            msg.attach(MIMEText(body, "html"))

            attachment.seek(0)
            part = MIMEBase("application", "octet-stream")
            part.set_payload(attachment.read())
            encoders.encode_base64(part)
            part.add_header("Content-Disposition", f"attachment; filename= {attachment_filename}")
            msg.attach(part)

            await run_in_threadpool(_send_raw_via_ses_sync, msg.as_bytes(), to)
        else:
            await run_in_threadpool(_send_via_ses_sync, subject, body, to)

        logger.info("Email sent to %s: %s", to, subject)
        return True

    except Exception as e:
        # Catches ClientError (real SES rejections) and BotoCoreError
        # subclasses like NoCredentialsError (AWS creds not configured/valid)
        # alike — send_email must never raise, since callers (signup, payment
        # confirmation) shouldn't fail their own request over email delivery.
        logger.error("Failed to send email to %s: %s", to, e)
        return False
