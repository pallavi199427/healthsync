import asyncio
import os
import sys
sys.path.insert(0, '..')

from src.db import get_db_connection
from src.repositories.journey import JourneyRepository

async def test():
    try:
        conn = await get_db_connection()
        journey_repo = JourneyRepository()

        milestones = await journey_repo.get_user_journey(conn, 132)

        print(f"User 132 has {len(milestones)} journey milestone rows:")
        if milestones:
            for m in milestones:
                print(f"  - {m.get('milestone_key')}: {m.get('status')} (sort_order: {m.get('sort_order')})")
        else:
            print("  (No journey_milestones rows found)")

        await conn.aclose()
    except Exception as e:
        print(f"Error: {e}")
        import traceback
        traceback.print_exc()

asyncio.run(test())
