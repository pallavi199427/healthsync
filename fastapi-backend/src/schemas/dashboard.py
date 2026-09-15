from __future__ import annotations

from typing import Optional

from pydantic import BaseModel


class NoteCreate(BaseModel):
    user_id: int
    noteType: str = "general"
    title: Optional[str] = None
    content: str
    tags: Optional[str] = None
    priority: str = "normal"
    createdBy: Optional[str] = None


class NoteUpdate(BaseModel):
    noteType: Optional[str] = None
    title: Optional[str] = None
    content: Optional[str] = None
    tags: Optional[str] = None
    priority: Optional[str] = None
    updatedBy: Optional[str] = None


class NoteDelete(BaseModel):
    deletedBy: Optional[str] = None


class ProtocolSave(BaseModel):
    protocol: dict
    auditReason: Optional[str] = None


class WeeklyTargetsSave(BaseModel):
    weekly_targets: dict
    auditReason: Optional[str] = None
