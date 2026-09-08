from __future__ import annotations

from typing import Any, Dict, List, Optional

from ..domain.body_metrics_calculator import compute_body_metrics
from ..repositories import BodyMetricsRepository
from ..schemas.body_metrics import BodyMetricCreate, BodyMetricUpdate


class BodyMetricsService:
    def __init__(self, repo: BodyMetricsRepository):
        self.repo = repo

    async def create_metric(self, user_id: int, data: BodyMetricCreate) -> Dict[str, Any] | None:
        computed = compute_body_metrics(
            weight_kg=data.weight,
            height_cm=data.height,
            neck_cm=data.neck_circumference,
            waist_cm=data.waist_circumference,
            hip_cm=data.hip_circumference,
            gender=data.gender,
            age=data.age,
        )

        return await self.repo.create_body_metric(
            user_id=user_id,
            measured_date=data.measured_date,
            weight=data.weight,
            height=data.height,
            neck_circumference=data.neck_circumference,
            waist_circumference=data.waist_circumference,
            hip_circumference=data.hip_circumference,
            bmi=computed.bmi,
            body_fat_percentage=computed.body_fat_percentage,
            vfa_cm2=computed.vfa_cm2,
            vfa_risk_category=computed.vfa_risk_category,
            vfa_formula_used=computed.vfa_formula_used,
            gender=data.gender,
            age=data.age,
            notes=data.notes,
            recorded_by=data.recorded_by,
        )

    async def get_metrics(self, user_id: int, limit: int = 50) -> List[Dict[str, Any]]:
        return await self.repo.get_body_metrics(user_id=user_id, limit=min(limit, 100))

    async def get_latest_metric(self, user_id: int) -> Optional[Dict[str, Any]]:
        return await self.repo.get_latest_body_metric(user_id=user_id)

    async def update_metric(
        self,
        user_id: int,
        metric_id: int,
        data: BodyMetricUpdate,
    ) -> Optional[Dict[str, Any]]:
        current = await self.repo.get_body_metric_by_id(metric_id=metric_id, user_id=user_id)
        if not current:
            return None

        final_weight = data.weight if data.weight is not None else current.get("weight")
        final_height = data.height if data.height is not None else current.get("height")
        final_neck = (
            data.neck_circumference
            if data.neck_circumference is not None
            else current.get("neck_circumference")
        )
        final_waist = (
            data.waist_circumference
            if data.waist_circumference is not None
            else current.get("waist_circumference")
        )
        final_hip = (
            data.hip_circumference
            if data.hip_circumference is not None
            else current.get("hip_circumference")
        )
        final_gender = data.gender if data.gender is not None else current.get("gender")
        final_age = data.age if data.age is not None else current.get("age")
        final_notes = data.notes if data.notes is not None else current.get("notes")

        computed = compute_body_metrics(
            weight_kg=final_weight,
            height_cm=final_height,
            neck_cm=final_neck,
            waist_cm=final_waist,
            hip_cm=final_hip,
            gender=final_gender,
            age=final_age,
        )

        return await self.repo.update_body_metric(
            metric_id=metric_id,
            user_id=user_id,
            weight=final_weight,
            height=final_height,
            neck_circumference=final_neck,
            waist_circumference=final_waist,
            hip_circumference=final_hip,
            bmi=computed.bmi,
            body_fat_percentage=computed.body_fat_percentage,
            vfa_cm2=computed.vfa_cm2,
            vfa_risk_category=computed.vfa_risk_category,
            vfa_formula_used=computed.vfa_formula_used,
            gender=final_gender,
            age=final_age,
            notes=final_notes,
        )

    async def delete_metric(self, user_id: int, metric_id: int) -> bool:
        return await self.repo.delete_body_metric(metric_id=metric_id, user_id=user_id)

