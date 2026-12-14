from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.routes.api import router as sentinel_api_router
from app.routes.health import router as health_router

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    print(f"[SentinelAI] Starting {settings.APP_NAME} ({settings.APP_VERSION})")
    yield
    print(f"[SentinelAI] Shutting down {settings.APP_NAME}")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Autonomous Predictive Infrastructure Failure Intelligence System",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router, prefix="/api/v1")
app.include_router(sentinel_api_router, prefix="/api")


@app.get("/", tags=["Root"])
async def root():
    return {
        "message": "SentinelAI FastAPI backend is online.",
        "docs_url": "/docs",
        "health_endpoint": "/api/v1/health",
    }
