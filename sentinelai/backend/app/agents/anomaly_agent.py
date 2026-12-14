import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict

from app.agents.state import SentinelAgentState
from app.ml.anomaly_detector import detect_sensor_anomaly


def run_anomaly_agent(state: SentinelAgentState, models_dir: Path) -> SentinelAgentState:
    """Agent 2: Execute Isolation Forest anomaly detection on validated sensor features."""
    start = time.perf_counter()
    logs = list(state.get("agent_logs", []))

    if not state.get("data_valid"):
        logs.append(
            {
                "agent_name": "Anomaly Detection Agent",
                "step_order": 2,
                "status": "SKIPPED",
                "duration_ms": 0,
                "executed_at": datetime.now(timezone.utc).isoformat(),
                "output_summary": {"reason": "Upstream data validation failed."},
            }
        )
        return {**state, "agent_logs": logs}

    reading = state["validated_reading"]
    iso_artifact = models_dir / "isolation_forest.joblib"

    if iso_artifact.exists():
        result: Dict[str, Any] = detect_sensor_anomaly(reading, iso_artifact)
    else:
        # Deterministic threshold-envelope baseline if Isolation Forest has not yet been trained
        abnormal = []
        if reading["temperature"] > 85.0:
            abnormal.append("temperature")
        if reading["vibration"] > 6.5:
            abnormal.append("vibration")
        if reading["pressure"] > 145.0 or reading["pressure"] < 70.0:
            abnormal.append("pressure")
        if reading["rpm"] > 2400.0 or reading["rpm"] < 600.0:
            abnormal.append("rpm")
        score = round(min(0.2 + 0.22 * len(abnormal), 0.98), 4)
        severity = "HIGH" if len(abnormal) >= 3 else "MEDIUM" if len(abnormal) == 2 else "LOW" if len(abnormal) == 1 else "NORMAL"
        result = {
            "is_anomaly": len(abnormal) > 0,
            "anomaly_score": score,
            "severity": severity,
            "abnormal_features": abnormal,
            "note": "Baseline statistical envelope check (train Isolation Forest in Model Management for learned scoring).",
        }

    duration_ms = int((time.perf_counter() - start) * 1000)
    logs.append(
        {
            "agent_name": "Anomaly Detection Agent",
            "step_order": 2,
            "status": "SUCCESS",
            "duration_ms": duration_ms,
            "executed_at": datetime.now(timezone.utc).isoformat(),
            "output_summary": result,
        }
    )

    return {**state, "anomaly_result": result, "agent_logs": logs}
