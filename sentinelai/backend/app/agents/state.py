from typing import Any, Dict, List, Optional, TypedDict


class SentinelAgentState(TypedDict, total=False):
    """Shared LangGraph workflow state passed sequentially across all six SentinelAI agents."""

    workflow_run_id: str
    machine_id: int
    machine_code: str
    machine_name: str
    machine_category: str
    raw_sensor_reading: Dict[str, Any]
    maintenance_history: List[Dict[str, Any]]

    # Agent 1 outputs
    validated_reading: Dict[str, float]
    engineered_features: Dict[str, float]
    data_quality_report: Dict[str, Any]
    data_valid: bool

    # Agent 2 outputs
    anomaly_result: Dict[str, Any]

    # Agent 3 outputs
    prediction_result: Dict[str, Any]

    # Agent 4 outputs
    explanation_result: Dict[str, Any]

    # Agent 5 outputs
    maintenance_recommendations: Dict[str, Any]

    # Agent 6 outputs
    report_result: Dict[str, Any]

    # Execution telemetry & error handling
    workflow_status: str
    agent_logs: List[Dict[str, Any]]
    errors: List[str]
