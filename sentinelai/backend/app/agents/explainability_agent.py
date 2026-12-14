import time
from datetime import datetime, timezone
from pathlib import Path

from app.agents.state import SentinelAgentState
from app.ml.explainability import compute_shap_explanation


def run_explainability_agent(state: SentinelAgentState) -> SentinelAgentState:
    """Agent 4: Compute exact SHAP feature attributions for the Failure Prediction Agent output."""
    start = time.perf_counter()
    logs = list(state.get("agent_logs", []))
    pred = state.get("prediction_result")

    if not pred or not pred.get("artifact_path"):
        logs.append(
            {
                "agent_name": "Explainability Agent",
                "step_order": 4,
                "status": "SKIPPED",
                "duration_ms": 0,
                "executed_at": datetime.now(timezone.utc).isoformat(),
                "output_summary": {"reason": "No prediction artifact available to explain."},
            }
        )
        return {**state, "agent_logs": logs}

    explanation = compute_shap_explanation(
        artifact_path=Path(pred["artifact_path"]),
        features=state["engineered_features"],
    )

    duration_ms = int((time.perf_counter() - start) * 1000)
    logs.append(
        {
            "agent_name": "Explainability Agent",
            "step_order": 4,
            "status": "SUCCESS",
            "duration_ms": duration_ms,
            "executed_at": datetime.now(timezone.utc).isoformat(),
            "output_summary": {"summary_text": explanation["summary_text"]},
        }
    )

    return {**state, "explanation_result": explanation, "agent_logs": logs}
