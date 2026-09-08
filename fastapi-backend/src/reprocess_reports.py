from __future__ import annotations

import argparse
import asyncio
import json
import logging
from typing import Any

from psycopg import AsyncConnection
from psycopg.rows import dict_row

from .settings import settings
from .services.report_analysis.pipeline import run_analysis_pipeline

logger = logging.getLogger(__name__)


def _report_score_sql() -> str:
    return """
        CASE
            WHEN report_json ? 'analysis' THEN report_json->'analysis'->'analysisResults'->>'overallRiskScore'
            ELSE report_json->'analysisResults'->>'overallRiskScore'
        END
    """


async def _fetch_target_reports(
    conn: AsyncConnection,
    user_id: int | None,
    report_id: int | None,
    risk_below: float | None,
) -> list[dict[str, Any]]:
    conditions = [
        "report_xml IS NOT NULL",
        "NULLIF(BTRIM(report_xml), '') IS NOT NULL",
    ]
    params: list[Any] = []

    if user_id is not None:
        conditions.append("user_id = %s")
        params.append(user_id)

    if report_id is not None:
        conditions.append("id = %s")
        params.append(report_id)

    if risk_below is not None:
        conditions.append(
            f"COALESCE(({_report_score_sql()})::numeric, 0) < %s"
        )
        params.append(risk_below)

    sql = f"""
        SELECT id, user_id, report_date, report_xml,
               {_report_score_sql()} AS risk_score
        FROM user_reports
        WHERE {" AND ".join(conditions)}
        ORDER BY report_date DESC NULLS LAST, generated_at DESC
    """

    async with conn.cursor() as cur:
        await cur.execute(sql, params)
        return await cur.fetchall()


async def _update_report(conn: AsyncConnection, report_id: int, report_json: dict[str, Any]) -> None:
    async with conn.cursor() as cur:
        await cur.execute(
            """
            UPDATE user_reports
            SET report_json = %s, generated_at = NOW()
            WHERE id = %s
            """,
            (json.dumps(report_json), report_id),
        )


async def run_reprocess(
    user_id: int | None,
    report_id: int | None,
    risk_below: float | None,
    limit: int | None,
) -> None:
    async with await AsyncConnection.connect(
        settings.DATABASE_URL,
        row_factory=dict_row,
        autocommit=False,
    ) as conn:
        rows = await _fetch_target_reports(conn, user_id=user_id, report_id=report_id, risk_below=risk_below)
        if limit is not None:
            rows = rows[:limit]

        logger.info("Found %s reports to reprocess", len(rows))

        updated = 0
        for row in rows:
            result = await run_analysis_pipeline(row["report_xml"], int(row["user_id"]))
            await _update_report(conn, int(row["id"]), result)
            updated += 1

            new_risk = (
                (((result.get("analysis") or {}).get("analysisResults") or {}).get("overallRiskScore"))
                if isinstance(result, dict)
                else None
            )
            logger.info(
                "Reprocessed report_id=%s user_id=%s old_risk=%s new_risk=%s",
                row["id"],
                row["user_id"],
                row.get("risk_score"),
                new_risk,
            )

        await conn.commit()
        logger.info("Updated %s reports", updated)


def main() -> None:
    parser = argparse.ArgumentParser(description="Reprocess stored lab reports with the analysis engine")
    parser.add_argument("--user-id", type=int, help="Only reprocess reports for this user")
    parser.add_argument("--report-id", type=int, help="Only reprocess this report row")
    parser.add_argument(
        "--risk-below",
        type=float,
        default=4.0,
        help="Only reprocess reports whose saved overallRiskScore is below this value (default: 4.0)",
    )
    parser.add_argument("--limit", type=int, help="Maximum number of reports to reprocess")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    asyncio.run(
        run_reprocess(
            user_id=args.user_id,
            report_id=args.report_id,
            risk_below=args.risk_below,
            limit=args.limit,
        )
    )


if __name__ == "__main__":
    main()
