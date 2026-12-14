import uuid
from pathlib import Path
from typing import Any, Dict, List
from langgraph.graph import END, START, StateGraph

from app.agents.anomaly_agent import run_anomaly_agent
from app.agents.data_agent import run_data_agent
from app.agents.explainability_agent import run_explainability_agent
from app.agents.maintenance_agent import run_maintenance_agent
from app.agents.prediction_agent import run_prediction_agent
from app.agents.report_agent import run_report_agent
from app.agents.state import SentinelAgentState


def _route_after_data(state: SentinelAgentState) -> str:
    return "anomaly_agent" if state.get("data_valid") else "report_agent"


def build_sentinel_workflow(models_dir: Path, reports_dir: Path):
    """Compile the six-agent LangGraph StateGraph with conditional error routing."""
    graph = StateGraph(SentinelAgentState)

    graph.add_node("data_agent", run_data_agent)
    graph.add_node("anomaly_agent", lambda s: run_anomaly_agent(s, models_dir))
    graph.add_node("prediction_agent", lambda s: run_prediction_agent(s, models_dir))
    graph.add_node("explainability_agent", run_explainability_agent)
    graph.add_node("maintenance_agent", run_maintenance_agent)
    graph.add_node("report_agent", lambda s: run_report_agent(s, reports_dir))

    graph.add_edge(START, "data_agent")
    graph.add_conditional_edges(
        "data_agent",
        _route_after_data,
        {
            "anomaly_agent": "anomaly_agent",
            "report_agent": "report_agent",
        },
    )
    graph.add_edge("anomaly_agent", "prediction_agent")
    graph.add_edge("prediction_agent", "explainability_agent")
    graph.add_edge("explainability_agent", "maintenance_agent")
    graph.add_edge("maintenance_agent", "report_agent")
    graph.add_edge("report_agent", END)

    return graph.compile()


def execute_multi_agent_pipeline(
    machine_id: int,
    machine_code: str,
    machine_name: str,
    machine_category: str,
    sensor_reading: Dict[str, Any],
    maintenance_history: List[Dict[str, Any]],
    models_dir: Path,
    reports_dir: Path,
) -> SentinelAgentState:
    """Execute the compiled LangGraph six-agent pipeline end to end."""
    workflow = build_sentinel_workflow(models_dir=models_dir, reports_dir=reports_dir)
    initial_state: SentinelAgentState = {
        "workflow_run_id": uuid.uuid4().hex[:12],
        "machine_id": machine_id,
        "machine_code": machine_code,
        "machine_name": machine_name,
        "machine_category": machine_category,
        "raw_sensor_reading": sensor_reading,
        "maintenance_history": maintenance_history,
        "agent_logs": [],
        "errors": [],
        "workflow_status": "RUNNING",
    }
    return workflow.invoke(initial_state)
