import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict

from app.agents.state import SentinelAgentState
from app.ml.classification_engine import predict_from_artifact


def _find_latest_classifier(models_dir: Path) -> Path | None:
    if not models_dir.exists():
        return None
    candidates = sorted(
        [
            p
            for p in models_dir.glob("*.joblib")
            if "isolation_forest" not in p.name and "cmapss" not in p.name
        ],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    return candidates[0] if candidates else None


def run_prediction_agent(state: SentinelAgentState, models_dir: Path) -> SentinelAgentState:
    """Agent 3: Run trained supervised ML classification model (never fabricated by LLM)."""
    start = time.perf_counter()
    logs = list(state.get("agent_logs", []))

    if not state.get("data_valid"):
        logs.append(
            {
                "agent_name": "Failure Prediction Agent",
                "step_order": 3,
                "status": "SKIPPED",
                "duration_ms": 0,
                "executed_at": datetime.now(timezone.utc).isoformat(),
                "output_summary": {"reason": "Upstream data validation failed."},
            }
        )
        return {**state, "agent_logs": logs}

    artifact = _find_latest_classifier(models_dir)
    if artifact is None:
        errors = list(state.get("errors", []))
        errors.append("No trained classification model artifact found in trained_models/.")
        logs.append(
            {
                "agent_name": "Failure Prediction Agent",
                "step_order": 3,
                "status": "FAILED",
                "duration_ms": int((time.perf_counter() - start) * 1000),
                "executed_at": datetime.now(timezone.utc).isoformat(),
                "output_summary": {"error": "No trained classifier available. Train a model first."},
            }
        )
        return {**state, "agent_logs": logs, "errors": errors}

    features = state["engineered_features"]
    prob, pred_class, confidence, version_tag = predict_from_artifact(artifact, features)

    result: Dict[str, Any] = {
        "model_name": artifact.stem.rsplit("_v", 1)[0],
        "model_version": version_tag,
        "artifact_path": str(artifact),
        "failure_probability": prob,
        "predicted_class": pred_class,
        "failure_category": "Thermal/Mechanical Overload Risk" if pred_class == 1 else "Nominal",
        "confidence_score": confidence,
    }

    duration_ms = int((time.perf_counter() - start) * 1000)
    logs.append(
        {
            "agent_name": "Failure Prediction Agent",
            "step_order": 3,
            "status": "SUCCESS",
            "duration_ms": duration_ms,
            "executed_at": datetime.now(timezone.utc).isoformat(),
            "output_summary": result,
        }
    )
    return {**state, "prediction_result": result, "agent_logs": logs}
