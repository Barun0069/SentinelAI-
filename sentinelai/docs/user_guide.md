# SentinelAI — User & Demonstration Guide

## Role Workflows
- **ADMIN**: Creates user accounts, registers machines, configures system parameters, trains models, monitors LangGraph agent logs, and downloads all PDF reports.
- **ENGINEER**: Monitors live and historical sensors, uploads CSV datasets, trains/compares ML models, inspects SHAP explanations, operates the 2D Digital Twin simulator, and approves draft maintenance recommendations.
- **MAINTENANCE_TECHNICIAN**: Views approved maintenance tasks, inspects machine health summaries, updates task execution status (`IN_PROGRESS` -> `COMPLETED`), and logs parts replaced.

## End-to-End Demo Sequence
1. Register or sign in as Admin/Engineer.
2. Add an industrial asset in **Machine Management** or inspect existing assets.
3. Stream or ingest readings in **Sensor Monitoring** (clearly tagged `SIMULATED`).
4. Upload an AI4I CSV in **Dataset Management** and train models in **Model Management**.
5. Run **Failure Prediction**, **Anomaly Detection**, and **Explainable AI (SHAP)**.
6. Trigger the 6-agent **LangGraph Workflow** in **Agent Monitoring** and download the generated PDF in **Reports**.
7. Test what-if overload conditions in **Digital Twin Simulation** and review recommendations in **Maintenance Management**.
