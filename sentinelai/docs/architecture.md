# SentinelAI — System Architecture (Phase 1)

## Overview
SentinelAI follows a decoupled client-server architecture:
- **Frontend (`sentinelai/frontend`)**: React 18 + Vite single-page application running on `http://127.0.0.1:5173`. Communicates exclusively via REST/WebSocket APIs using `VITE_API_BASE_URL`.
- **Backend (`sentinelai/backend`)**: Python FastAPI + Uvicorn ASGI service running on `http://127.0.0.1:8000`. Enforces CORS, Pydantic validation, authentication (Phase 2), ML/DL inference (Phases 4–6), LangGraph multi-agent orchestration (Phase 7), and Groq Cloud AI calls (Phase 13).

## Phase 1 Connectivity Flow
1. Browser loads React app from Vite (`127.0.0.1:5173`).
2. `api.js` sends `GET /api/v1/health` and `GET /api/v1/system/info` to FastAPI (`127.0.0.1:8000`).
3. FastAPI `CORSMiddleware` validates the origin against `CORS_ORIGINS` in `backend/.env`.
4. Pydantic serializes the structured health payload back to React.
