from datetime import datetime
from typing import Dict, List
from pydantic import BaseModel


class HealthCheckResponse(BaseModel):
    """Schema returned by GET /api/v1/health."""

    status: str
    service: str
    version: str
    environment: str
    phase: str
    timestamp_utc: datetime
    database_configured: bool
    ml_engine_ready: bool
    notes: str


class SystemModuleStatus(BaseModel):
    """Status entry for each SentinelAI module during incremental build."""

    module: str
    phase: int
    status: str


class SystemInfoResponse(BaseModel):
    """Schema returned by GET /api/v1/system/info."""

    project: str
    phase: str
    api_prefix: str
    cors_origins: List[str]
    modules: List[SystemModuleStatus]
    capabilities: Dict[str, bool]
