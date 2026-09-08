from __future__ import annotations

from dataclasses import dataclass

from psycopg import AsyncConnection


@dataclass
class BaseRepository:
    conn: AsyncConnection
