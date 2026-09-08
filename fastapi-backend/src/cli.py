import asyncio
import argparse
import logging

from psycopg.rows import dict_row
from psycopg import AsyncConnection

from .settings import settings
from .repositories.health_repo import HealthRepository
from .compute.local_engine import LocalEngine

logger = logging.getLogger(__name__)


async def run(user: str, days: list[int]):
    async with await AsyncConnection.connect(
        settings.DATABASE_URL, row_factory=dict_row, autocommit=True
    ) as conn:
        health_repo = HealthRepository(conn)
        engine = LocalEngine(health_repo)
        logger.info(f"Computing metrics for user {user}, days: {days}")
        res = await engine.run_for_days(user, days)
        logger.info(f"Done: {res}")


def main():
    p = argparse.ArgumentParser(description="Recompute daily metrics for a user")
    p.add_argument("--user", required=True, help="User ID")
    p.add_argument("--days", required=True, help="Comma separated YYYYMMDD")
    args = p.parse_args()
    days = [int(x.strip()) for x in args.days.split(",") if x.strip()]
    asyncio.run(run(args.user, days))


if __name__ == "__main__":
    main()
