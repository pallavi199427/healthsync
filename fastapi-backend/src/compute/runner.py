from typing import List, Dict, Any
from abc import ABC, abstractmethod

class ComputeRunner(ABC):
    @abstractmethod
    async def run_for_days(self, user_id: str, days_yyyymmdd: List[int], now: int | None = None) -> Dict[str, int]:
        ...
