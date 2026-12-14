import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict

from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app.agents.state import SentinelAgentState


def generate_equipment_pdf_report(report_path: Path, payload: Dict[str, Any]) -> Path:
    """Generate a structured technical PDF equipment health report using ReportLab."""
    report_path.parent.mkdir(parents=True, exist_ok=True)
    pdf = canvas.Canvas(str(report_path), pagesize=letter)
    width, height = letter
    y = height - 50

    def write_line(text: str, font: str = "Helvetica", size: int = 10, gap: int = 16):
        nonlocal y
        if y < 60:
            pdf.showPage()
            y = height - 50
        pdf.setFont(font, size)
        pdf.drawString(50, y, text[:110])
        y -= gap

    write_line("SentinelAI — Autonomous Predictive Infrastructure Intelligence Report", "Helvetica-Bold", 14, 24)
    write_line(f"Generated (UTC): {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}", "Helvetica", 9, 18)
    write_line(f"Machine: {payload.get('machine_code')} — {payload.get('machine_name')}", "Helvetica-Bold", 11, 18)
    write_line(f"Workflow Run ID: {payload.get('workflow_run_id', 'N/A')}", "Helvetica", 10, 20)

    write_line("1. Validated Sensor Telemetry", "Helvetica-Bold", 11, 16)
    for k, v in (payload.get("validated_reading") or {}).items():
        write_line(f"   - {k}: {v}", "Helvetica", 10, 14)

    y -= 8
    write_line("2. Isolation Forest Anomaly Analysis", "Helvetica-Bold", 11, 16)
    anom = payload.get("anomaly_result") or {}
    write_line(f"   - Is Anomaly: {anom.get('is_anomaly')} | Score: {anom.get('anomaly_score')} | Severity: {anom.get('severity')}", "Helvetica", 10, 14)
    write_line(f"   - Abnormal Features: {', '.join(anom.get('abnormal_features', [])) or 'None'}", "Helvetica", 10, 18)

    write_line("3. Supervised Failure Prediction", "Helvetica-Bold", 11, 16)
    pred = payload.get("prediction_result") or {}
    write_line(f"   - Model: {pred.get('model_name')} ({pred.get('model_version')})", "Helvetica", 10, 14)
    write_line(f"   - Failure Probability: {pred.get('failure_probability')} | Confidence: {pred.get('confidence_score')}", "Helvetica", 10, 18)

    write_line("4. SHAP Explainability Contributions", "Helvetica-Bold", 11, 16)
    exp = payload.get("explanation_result") or {}
    write_line(f"   - Summary: {exp.get('summary_text', 'N/A')}", "Helvetica", 10, 14)
    for item in (exp.get("top_contributors") or [])[:5]:
        write_line(f"   - {item['feature']}: value={item['value']}, shap={item['shap_value']}", "Helvetica", 9, 13)

    y -= 8
    write_line("5. Draft Maintenance Recommendation (Human Approval Required)", "Helvetica-Bold", 11, 16)
    maint = payload.get("maintenance_recommendations") or {}
    write_line(f"   - Priority: {maint.get('priority')} | Title: {maint.get('draft_task_title')}", "Helvetica", 10, 14)
    write_line(f"   - Window: {maint.get('recommended_action_window')}", "Helvetica", 10, 14)

    pdf.save()
    return report_path


def run_report_agent(state: SentinelAgentState, reports_dir: Path) -> SentinelAgentState:
    """Agent 6: Compile multi-agent outputs and write a downloadable PDF health report."""
    start = time.perf_counter()
    logs = list(state.get("agent_logs", []))

    run_id = state.get("workflow_run_id", "run")
    machine_code = state.get("machine_code", "MCH")
    pdf_path = reports_dir / f"sentinelai_report_{machine_code}_{run_id}.pdf"

    generate_equipment_pdf_report(pdf_path, dict(state))
    report_meta: Dict[str, Any] = {
        "file_path": str(pdf_path),
        "filename": pdf_path.name,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }

    duration_ms = int((time.perf_counter() - start) * 1000)
    logs.append(
        {
            "agent_name": "Report Generation Agent",
            "step_order": 6,
            "status": "SUCCESS",
            "duration_ms": duration_ms,
            "executed_at": datetime.now(timezone.utc).isoformat(),
            "output_summary": report_meta,
        }
    )

    return {
        **state,
        "report_result": report_meta,
        "workflow_status": "COMPLETED_WITH_ERRORS" if state.get("errors") else "COMPLETED",
        "agent_logs": logs,
    }
