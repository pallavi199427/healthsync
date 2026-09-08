from __future__ import annotations

import json
import logging
from typing import Any, Optional

logger = logging.getLogger(__name__)


class AuditLogRepository:
    """
    Writes to audit_log on its OWN connection/transaction, independent of the
    request-scoped transaction from Depends(get_db). This is deliberate: get_db() wraps
    an entire request in one transaction that rolls back on any exception, but the most
    important audit entries (a failed login, a rejected action) are written right before
    the route raises an error — if audit writes shared that transaction, every failure
    audit entry would be silently rolled back along with the failure itself, defeating
    the whole point of an audit trail. A logging failure must also never break the
    request it's trying to log, so failures here are caught and logged, not raised.
    """

    async def record(
        self,
        actor: str,
        action: str,
        resource_type: Optional[str] = None,
        resource_id: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
        ip_address: Optional[str] = None,
    ) -> None:
        try:
            from ..db import get_pool  # local import: avoids a circular import at
            # package-init time (src.db imports src.cron.phase_evaluator, which imports
            # src.repositories.phase_repo, which triggers repositories/__init__.py,
            # which imports this module — importing db at module scope here would
            # complete that cycle before src.db finishes initializing)
            pool = get_pool()
            async with pool.connection() as conn:
                async with conn.transaction():
                    async with conn.cursor() as cur:
                        await cur.execute(
                            """
                            INSERT INTO audit_log (actor, action, resource_type, resource_id, metadata, ip_address)
                            VALUES (%s, %s, %s, %s, %s, %s)
                            """,
                            (
                                actor,
                                action,
                                resource_type,
                                str(resource_id) if resource_id is not None else None,
                                json.dumps(metadata) if metadata is not None else None,
                                ip_address,
                            ),
                        )
        except Exception:
            logger.exception("Failed to write audit log entry: actor=%s action=%s", actor, action)

    async def list_recent(
        self, conn, limit: int = 50, offset: int = 0, action: Optional[str] = None,
    ) -> list[dict]:
        import psycopg.rows

        where = "WHERE action = %s" if action else ""
        params = (action, limit, offset) if action else (limit, offset)
        async with conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                f"""
                SELECT id, occurred_at, actor, action, resource_type, resource_id, metadata, ip_address
                FROM audit_log
                {where}
                ORDER BY occurred_at DESC
                LIMIT %s OFFSET %s
                """,
                params,
            )
            return await cur.fetchall()

    async def count(self, conn, action: Optional[str] = None) -> int:
        import psycopg.rows

        where = "WHERE action = %s" if action else ""
        params = (action,) if action else ()
        async with conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(f"SELECT count(*) AS count FROM audit_log {where}", params)
            row = await cur.fetchone()
            return row["count"]
