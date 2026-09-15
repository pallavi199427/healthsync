from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


class VoiceGlucoChatRequest(BaseModel):
    message: str = Field(..., min_length=1)
    user_id: Optional[str] = None
    timezone: str = "Asia/Kolkata"
    dateMode: Literal["auto_latest", "strict", "manual"] = "auto_latest"
    startDate: Optional[str] = None
    endDate: Optional[str] = None


class VoiceGlucoDataWindow(BaseModel):
    startDate: Optional[str] = None
    endDate: Optional[str] = None
    timezone: str
    mode: str


class VoiceGlucoDataQuality(BaseModel):
    status: Literal["ok", "empty", "partial", "error"]
    message: str
    readingCount: int = 0


class VoiceGlucoWidgetSpec(BaseModel):
    widget_id: str
    title: str
    data: dict[str, Any] = Field(default_factory=dict)


class VoiceGlucoChatResponse(BaseModel):
    intent: str
    widget_id: str
    spokenAnswer: str
    dataWindow: VoiceGlucoDataWindow
    dataQuality: VoiceGlucoDataQuality
    widgetSpec: VoiceGlucoWidgetSpec
    patient: Optional[dict[str, Any]] = None
    llmUsed: bool = False
