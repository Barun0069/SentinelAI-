# SentinelAI — PostgreSQL Database Architecture

## Overview
SentinelAI uses PostgreSQL 16 managed via SQLAlchemy 2.0 ORM (`app/models/entities.py`), Alembic migrations, and the canonical DDL in `app/database/schema.sql`.

## Database Creation (Windows psql / pgAdmin)
```sql
CREATE DATABASE sentinelai_db;
```
Then apply `app/database/schema.sql` or run `alembic upgrade head` inside `sentinelai/backend`.

## All 18 Tables Explained
1. **users**: Stores account profiles, `bcrypt` password hashes, and RBAC roles (`ADMIN`, `ENGINEER`, `MAINTENANCE_TECHNICIAN`).
2. **machines**: Industrial equipment registry with unique `machine_code`, category metadata JSON, operating hours, and health status.
3. **sensors**: Per-machine sensor threshold configurations (warning/critical limits for temperature, vibration, pressure, RPM).
4. **sensor_readings**: Time-series sensor observations tagged with `data_source` (`SIMULATED` vs historical imports) and indexed by `(machine_id, recorded_at)`.
5. **datasets**: Uploaded CSV metadata, missing-value counts, duplicate counts, and schema summaries.
6. **model_versions**: Versioned ML/DL/RUL artifacts (`artifact_path`, `metrics_json`, dataset lineage).
7. **predictions**: Supervised failure probability outputs linked to exact `model_versions`.
8. **anomaly_events**: Unsupervised Isolation Forest anomaly scores and severity tiers (`NORMAL`, `LOW`, `MEDIUM`, `HIGH`).
9. **explanations**: Exact SHAP local attributions (`shap_values_json`, `top_contributors_json`, `base_value`) linked 1:1 to a prediction.
10. **maintenance_tasks**: Preventive/corrective work orders requiring human Engineer/Admin approval before execution.
11. **maintenance_history**: Completed maintenance logs, technician notes, and parts replaced.
12. **agent_logs**: Step-by-step LangGraph execution audit trail across all six specialized agents.
13. **simulation_sessions**: Isolated 2D Digital Twin what-if sessions (never mixed with physical equipment records).
14. **simulation_readings**: Synthetic telemetry and risk outputs recorded per Digital Twin simulation step.
15. **reports**: Metadata and server paths for ReportLab-generated PDF equipment health reports.
16. **ai_conversations**: User-scoped Groq AI Assistant chat sessions.
17. **ai_messages**: Grounded user and assistant messages with model provenance.
18. **audit_logs**: Security and compliance trail for logins, machine edits, model training, and deletions.
