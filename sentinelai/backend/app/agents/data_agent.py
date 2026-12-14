import time
from datetime import datetime, timezone
from typing import Any, Dict

from app.agents.state import SentinelAgentState
from app.ml.classification_engine import map_sensor_reading_to_features

SENSOR_BOUNDS = {
    "temperature": (-30.0, 250.0),
    "vibration": (0.0, 50.0),
    "pressure": (0.0, 500.0),
    "rpm": (0.0, 15000.0),
    "operating_hours": (0.0, 200000.0),
}


def run_data_agent(state: SentinelAgentState) -> SentinelAgentState:
    """Agent 1: Validate raw sensor payload, detect missing/out-of-range values, and engineer features."""
    start = time.perf_counter()
    raw: Dict[str, Any] = state.get("raw_sensor_reading", {})
    missing = [k for k in SENSOR_BOUNDS if raw.get(k) is None]
    out_of_bounds: Dict[str, Any] = {}
    validated: Dict[str, float] = {}

    for key, (low, high) in SENSOR_BOUNDS.items():
        val = raw.get(key)
        if val is None:
            continue
        try:
            num = float(val)
        except (TypeError, ValueError):
            out_of_bounds[key] = f"Non-numeric value: {val}"
            continue
        if num < low or num > high:
            out_of_bounds[key] = f"Value {num} outside physical bounds [{low}, {high}]"
        validated[key] = round(num, 4)

    data_valid = len(missing) == 0 and len(out_of_bounds) == 0
    engineered = (
        map_sensor_reading_to_features(
            temperature_c=validated["temperature"],
            vibration=validated["vibration"],
            pressure=validated["pressure"],
            rpm=validated["rpm"],
            operating_hours=validated["operating_hours"],
        )
        if data_valid
        else {}
    )

    quality_report = {
        "missing_fields": missing,
        "out_of_bounds_fields": out_of_bounds,
        "data_source": raw.get("data_source", "SIMULATED"),
        "preprocessing_status": "PASSED" if data_valid else "FAILED",
    }

    duration_ms = int((time.perf_counter() - start) * 1000)
    logs = list(state.get("agent_logs", []))
    logs.append(
        {
            "agent_name": "Data Intelligence Agent",
            "step_order": 1,
            "status": "SUCCESS" if data_valid else "FAILED",
            "duration_ms": duration_ms,
            "executed_at": datetime.now(timezone.utc).isoformat(),
            "output_summary": quality_report,
        }
    )

    errors = list(state.get("errors", []))
    if not data_valid:
        errors.append(f"Data Intelligence Agent rejected reading: {quality_report}")

    return {
        **state,
        "validated_reading": validated,
        "engineered_features": engineered,
        "data_quality_report": quality_report,
        "data_valid": data_valid,
        "agent_logs": logs,
        "errors": errors,
    }
