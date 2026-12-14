# SentinelAI — Autonomous Predictive Infrastructure Failure Intelligence System

Complete 16-phase full-stack research and industrial monitoring platform.

## Implemented Architecture
- **Frontend (`sentinelai/frontend` & live preview `/src`)**: React + Vite industrial control room with Recharts telemetry, interactive SVG 2D Digital Twin, CSV dataset explorer, SHAP attribution viewer, NASA C-MAPSS RUL curve, 6-agent workflow console, RBAC auth, and grounded AI Assistant.
- **Backend (`sentinelai/backend`)**: Python FastAPI + SQLAlchemy 2.0 + Alembic + PostgreSQL (18 tables in `app/database/schema.sql`), Scikit-learn / XGBoost / PyTorch LSTM / Isolation Forest / SHAP (`app/ml/`), LangGraph 6-agent orchestrator (`app/agents/`), Groq Cloud API (`app/services/groq_service.py`), and ReportLab PDF export (`app/agents/report_agent.py`).
- **Documentation (`sentinelai/docs`)**: `architecture.md`, `database.md`, `api_documentation.md`, `research_methodology.md`, and `user_guide.md`.

## Windows Local Setup
1. Create PostgreSQL database `sentinelai_db` and apply `backend/app/database/schema.sql`.
2. In `sentinelai/backend`:
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   Copy-Item .env.example .env
   uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
   ```
3. In `sentinelai/frontend`:
   ```powershell
   npm install
   Copy-Item .env.example .env
   npm run dev
   ```
