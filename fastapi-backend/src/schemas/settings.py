from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

SettingType = Literal["string", "boolean", "integer"]


class SettingItem(BaseModel):
    key: str
    value: object  # bool | int | str, matching the field's real type
    type: SettingType
    label: str
    description: str


class SettingsListResponse(BaseModel):
    settings: list[SettingItem]


class SettingsUpdateBody(BaseModel):
    key: str
    value: object
