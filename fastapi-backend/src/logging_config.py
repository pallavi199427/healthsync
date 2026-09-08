"""
Structured logging configuration.

Call configure_logging() once at startup (before other imports that log).
- dev/uat: human-readable format
- prod: JSON lines for log aggregators
"""
from __future__ import annotations

import json
import logging


class _JsonFormatter(logging.Formatter):
    """Single-line JSON log records for production."""

    def format(self, record: logging.LogRecord) -> str:
        return json.dumps(
            {
                "ts": self.formatTime(record, self.datefmt),
                "level": record.levelname,
                "logger": record.name,
                "msg": record.getMessage(),
            },
            default=str,
        )


def configure_logging(environment: str = "dev") -> None:
    """Set up root logger with appropriate formatter."""
    root = logging.getLogger()

    # Avoid duplicate handlers if called multiple times
    if root.handlers:
        return

    handler = logging.StreamHandler()

    if environment == "prod":
        handler.setFormatter(_JsonFormatter())
    else:
        handler.setFormatter(
            logging.Formatter("%(asctime)s %(name)s %(levelname)s %(message)s")
        )

    root.setLevel(logging.INFO)
    root.addHandler(handler)
