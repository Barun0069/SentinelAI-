from datetime import datetime, timezone
from fastapi import APIRouter, Depends

from app.core.config import Settings, get_settings
from app.schemas.health import (
    HealthCheckResponse,
    SystemInfoResponse,
    SystemModuleStatus,
)

router = APIRouter(tags=["System & Connectivity"])


@router.get(
    "/health",
    response_model=HealthCheckResponse,
    summary="Verify backend health and Phase 1 connectivity",
)
async def health_check(settings: Settings = Depends(get_settings)) -> HealthCheckResponse:
    """Return live backend service health for frontend connectivity testing."""
    return HealthCheckResponse(
        status="healthy",
        service=settings.APP_NAME,
        version=settings.APP_VERSION,
        environment=settings.APP_ENV,
        phase="Phase 1 - Initialization & Environment Setup",
        timestamp_utc=datetime.now(timezone.utc),
        database_configured=False,  # Configured in Phase 2 (PostgreSQL + SQLAlchemy)
        ml_engine_ready=False,      # Configured in Phases 4-6 (ML, Anomaly, SHAP, RUL)
        notes="FastAPI service is running. PostgreSQL and ML pipelines activate in upcoming phases.",
    )


@router.get(
    "/system/info",
    response_model=SystemInfoResponse,
    summary="Inspect SentinelAI Phase 1 architecture status",
)
async def system_info(settings: Settings = Depends(get_settings)) -> SystemInfoResponse:
    """Return active module statuses and environment metadata (no secrets exposed)."""
    modules = [
        SystemModuleStatus(module="Core FastAPI Server & CORS", phase=1, status="active"),
        SystemModuleStatus(module="PostgreSQL & JWT Auth", phase=2, status="pending"),
        SystemModuleStatus(module="Dataset Pipelines (AI4I / C-MAPSS)", phase=3, status="pending"),
        SystemModuleStatus(module="ML & Deep Learning Engine", phase=4, status="pending"),
        SystemModuleStatus(module="Isolation Forest & SHAP XAI", phase=5, status="pending"),
        SystemModuleStatus(module="LangGraph Six-Agent Orchestrator", phase=7, status="pending"),
        SystemModuleStatus(module="2D Digital Twin Simulation", phase=11, status="pending"),
    ]
    return SystemInfoResponse(
        project="SentinelAI - Autonomous Predictive Infrastructure Failure Intelligence System",
        phase="Phase 1",
        api_prefix="/api/v1",
        cors_origins=settings.cors_origins_list,
        modules=modules,
        capabilities={
            "fastapi_online": True,
            "cors_enabled": True,
            "postgresql_connected": False,
            "groq_configured": False,
        },
    )
