# SentinelAI — REST & WebSocket API Documentation

All authenticated routes require `Authorization: Bearer <JWT_TOKEN>` issued by `POST /api/auth/login`.

## Endpoints Summary
- **Health**: `GET /api/v1/health`, `GET /api/v1/system/info`
- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- **Machines**: `GET /api/machines`, `POST /api/machines` (Admin/Engineer), `GET /api/machines/{machine_id}`, `PUT /api/machines/{machine_id}`, `DELETE /api/machines/{machine_id}` (Admin)
- **Sensors**: `GET /api/sensors`, `GET /api/sensors/readings`, `POST /api/sensors/readings`, `WS /api/ws/sensors/{machine_id}`
- **Datasets**: `POST /api/datasets/upload`, `GET /api/datasets`, `GET /api/datasets/{dataset_id}`
- **Models**: `GET /api/models`, `POST /api/models/train`, `GET /api/models/evaluations`
- **Predictions & Anomalies & SHAP**: `POST /api/predictions/run`, `GET /api/predictions`, `GET /api/predictions/{prediction_id}`, `POST /api/anomalies/detect`, `GET /api/anomalies`, `POST /api/explainability/run`, `GET /api/explainability/{prediction_id}`
- **Digital Twin**: `POST /api/digital-twin/simulate`, `GET /api/digital-twin/status`, `POST /api/digital-twin/reset`
- **Maintenance**: `GET /api/maintenance/tasks`, `POST /api/maintenance/tasks`, `PUT /api/maintenance/tasks/{task_id}`
- **Agents & Reports**: `POST /api/agents/workflow/run`, `GET /api/agents/logs`, `POST /api/reports/generate`, `GET /api/reports`, `GET /api/reports/{report_id}/download`
- **AI Assistant**: `POST /api/assistant/chat`, `GET /api/assistant/history`
