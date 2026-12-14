import asyncio
import time
from datetime import datetime, timezone
from typing import Any, Dict

from app.agents.state import SentinelAgentState
from app.services.groq_service import build_grounded_context_summary, generate_groq_completion


def run_maintenance_agent(state: SentinelAgentState) -> SentinelAgentState:
    """Agent 5: Synthesize anomaly, ML prediction, and SHAP data into draft maintenance recommendations.

    Never executes physical equipment actions; all drafts require human approval.
    """
    start = time.perf_counter()
    logs = list(state.get("agent_logs", []))

    anomaly = state.get("anomaly_result", {})
    prediction = state.get("prediction_result", {})
    explanation = state.get("explanation_result", {})
    history = state.get("maintenance_history", [])

    prob = float(prediction.get("failure_probability", 0.0))
    severity = anomaly.get("severity", "NORMAL")

    if prob >= 0.7 or severity == "HIGH":
        priority = "HIGH"
        action_window = "Immediate inspection within 4 hours (requires Engineer/Admin approval)"
    elif prob >= 0.4 or severity == "MEDIUM":
        priority = "MEDIUM"
        action_window = "Schedule preventive inspection within 24 hours"
    else:
        priority = "LOW"
        action_window = "Continue routine telemetry monitoring"

    grounded_context = build_grounded_context_summary(
        {
            "machine_code": state.get("machine_code"),
            "machine_name": state.get("machine_name"),
            "anomaly": anomaly,
            "prediction": {k: v for k, v in prediction.items() if k != "artifact_path"},
            "top_shap_drivers": explanation.get("top_contributors", [])[:3],
            "recent_maintenance_history": history[:3],
        }
    )

    system_prompt = (
        "You are the SentinelAI Maintenance Intelligence Agent. Summarize ONLY the verified "
        "telemetry, anomaly, prediction, and SHAP facts provided. Do not invent numbers or claim "
        "to execute physical machinery controls. Recommend human-reviewed inspection steps."
    )

    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            llm_reply = {
                "used_groq": False,
                "model": "deterministic-sync-fallback",
                "content": (
                    f"Draft recommendation ({priority} priority): Failure risk {prob:.1%}, "
                    f"anomaly severity {severity}. {explanation.get('summary_text', '')} "
                    f"Action: {action_window}."
                ),
            }
        else:
            llm_reply = loop.run_until_complete(generate_groq_completion(system_prompt, grounded_context))
    except RuntimeError:
        llm_reply = asyncio.run(generate_groq_completion(system_prompt, grounded_context))

    recommendations: Dict[str, Any] = {
        "priority": priority,
        "recommended_action_window": action_window,
        "requires_human_approval": True,
        "draft_task_title": f"[{priority}] Inspect {state.get('machine_code', 'Equipment')} — {prediction.get('failure_category', 'Telemetry Check')}",
        "advisory_narrative": llm_reply["content"],
        "llm_provider": llm_reply["model"],
    }

    duration_ms = int((time.perf_counter() - start) * 1000)
    logs.append(
        {
            "agent_name": "Maintenance Intelligence Agent",
            "step_order": 5,
            "status": "SUCCESS",
            "duration_ms": duration_ms,
            "executed_at": datetime.now(timezone.utc).isoformat(),
            "output_summary": {"priority": priority, "llm_provider": llm_reply["model"]},
        }
    )

    return {**state, "maintenance_recommendations": recommendations, "agent_logs": logs}
