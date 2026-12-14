from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
import asyncio
import random

import pandas as pd
from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.responses import FileResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.agents.orchestrator import execute_multi_agent_pipeline
from app.agents.report_agent import generate_equipment_pdf_report
from app.core.config import Settings, get_settings
from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
)
from app.database.session import get_db
from app.digital_twin.simulator import evaluate_digital_twin_scenario
from app.ml.anomaly_detector import detect_sensor_anomaly
from app.ml.classification_engine import (
    map_sensor_reading_to_features,
    predict_from_artifact,
    train_and_evaluate_classifier,
)
from app.ml.explainability import compute_shap_explanation
from app.ml.preprocessing import inspect_csv_dataset, preprocess_ai4i_dataframe
from app.models.entities import (
    AIConversation,
    AIMessage,
    AgentLog,
    AnomalyEvent,
    AuditLog,
    Dataset,
    Explanation,
    Machine,
    MachineStatus,
    MaintenanceHistory,
    MaintenanceTask,
    ModelVersion,
    Prediction,
    Report,
    Sensor,
    SensorReading,
    SimulationReading,
    SimulationSession,
    TaskStatus,
    User,
    UserRole,
)
from app.services.groq_service import build_grounded_context_summary, generate_groq_completion

router = APIRouter()


# ------------------------------------------------------------------------------
# Pydantic Request Schemas
# ------------------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=8, max_length=128)
    role: UserRole = UserRole.ENGINEER
    department: Optional[str] = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class MachineCreateRequest(BaseModel):
    machine_code: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=2, max_length=150)
    category: str
    manufacturer: str
    installation_date: datetime
    operating_hours: float = 0.0
    location: str
    metadata_json: Dict[str, Any] = Field(default_factory=dict)


class SensorReadingRequest(BaseModel):
    machine_id: int
    temperature: float
    vibration: float
    pressure: float
    rpm: float
    operating_hours: float
    data_source: str = "SIMULATED"


class PredictionRequest(BaseModel):
    machine_id: int
    model_version_id: Optional[int] = None
    temperature: float
    vibration: float
    pressure: float
    rpm: float
    operating_hours: float
    data_source: str = "SIMULATED"


class DigitalTwinRequest(BaseModel):
    machine_id: int
    scenario_name: str = "What-If Stress Scenario"
    speed_multiplier: float = 1.0
    temperature: float
    vibration: float
    pressure: float
    rpm: float
    operating_hours: float


class MaintenanceTaskCreate(BaseModel):
    machine_id: int
    title: str
    description: str
    priority: str = "MEDIUM"
    assigned_to_id: Optional[int] = None


class MaintenanceTaskUpdate(BaseModel):
    status: Optional[TaskStatus] = None
    assigned_to_id: Optional[int] = None
    action_taken: Optional[str] = None
    parts_replaced: Optional[str] = None


class TrainModelRequest(BaseModel):
    dataset_id: int
    algorithm: str = Field(pattern="^(logistic_regression|random_forest|gradient_boosting|xgboost)$")


class AssistantChatRequest(BaseModel):
    conversation_id: Optional[int] = None
    machine_id: Optional[int] = None
    message: str = Field(min_length=1, max_length=4000)


class WorkflowRunRequest(BaseModel):
    machine_id: int
    temperature: float
    vibration: float
    pressure: float
    rpm: float
    operating_hours: float


def _log_audit(db: Session, user_id: Optional[int], action: str, resource_type: str, resource_id: Optional[str], details: Dict[str, Any]):
    db.add(
        AuditLog(
            user_id=user_id,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            details_json=details,
        )
    )


# ------------------------------------------------------------------------------
# Authentication Endpoints
# ------------------------------------------------------------------------------
@router.post("/auth/register", status_code=status.HTTP_201_CREATED)
def register_user(payload: RegisterRequest, db: Session = Depends(get_db)):
    if db.query(User).filter(User.email == payload.email).first():
        raise HTTPException(status_code=400, detail="Email is already registered.")
    existing_admin = db.query(User).filter(User.role == UserRole.ADMIN).first()
    assigned_role = payload.role
    if assigned_role == UserRole.ADMIN and existing_admin is not None:
        raise HTTPException(status_code=403, detail="Admin role can only be provisioned by an existing Admin.")

    user = User(
        email=payload.email,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        role=assigned_role,
        department=payload.department,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role.value,
    }


@router.post("/auth/login")
def login_user(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email, User.is_active.is_(True)).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = create_access_token(user)
    _log_audit(db, user.id, "LOGIN", "USER", str(user.id), {"email": user.email})
    db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": user.role.value,
        },
    }


@router.get("/auth/me")
def get_me(current_user: User = Depends(get_current_user)):
    return {
        "id": current_user.id,
        "email": current_user.email,
        "full_name": current_user.full_name,
        "role": current_user.role.value,
        "department": current_user.department,
    }


# ------------------------------------------------------------------------------
# Machines Endpoints
# ------------------------------------------------------------------------------
@router.get("/machines")
def list_machines(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(Machine).order_by(Machine.id.asc()).all()


@router.post("/machines", status_code=status.HTTP_201_CREATED)
def create_machine(
    payload: MachineCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
):
    if db.query(Machine).filter(Machine.machine_code == payload.machine_code).first():
        raise HTTPException(status_code=400, detail="Machine code already exists.")
    machine = Machine(**payload.model_dump())
    db.add(machine)
    db.flush()
    _log_audit(db, current_user.id, "CREATE_MACHINE", "MACHINE", str(machine.id), {"code": machine.machine_code})
    db.commit()
    db.refresh(machine)
    return machine


@router.get("/machines/{machine_id}")
def get_machine(machine_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    machine = db.query(Machine).filter(Machine.id == machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")
    return machine


@router.put("/machines/{machine_id}")
def update_machine(
    machine_id: int,
    payload: MachineCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
):
    machine = db.query(Machine).filter(Machine.id == machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")
    for key, value in payload.model_dump().items():
        setattr(machine, key, value)
    _log_audit(db, current_user.id, "UPDATE_MACHINE", "MACHINE", str(machine.id), {"code": machine.machine_code})
    db.commit()
    db.refresh(machine)
    return machine


@router.delete("/machines/{machine_id}")
def delete_machine(
    machine_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    machine = db.query(Machine).filter(Machine.id == machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")
    db.delete(machine)
    _log_audit(db, current_user.id, "DELETE_MACHINE", "MACHINE", str(machine_id), {})
    db.commit()
    return {"deleted": True, "machine_id": machine_id}


# ------------------------------------------------------------------------------
# Sensors & Readings + WebSocket Stream
# ------------------------------------------------------------------------------
@router.get("/sensors")
def list_sensors(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(Sensor).all()


@router.get("/sensors/readings")
def list_sensor_readings(
    machine_id: Optional[int] = None,
    limit: int = 100,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    query = db.query(SensorReading)
    if machine_id is not None:
        query = query.filter(SensorReading.machine_id == machine_id)
    return query.order_by(SensorReading.recorded_at.desc()).limit(min(limit, 500)).all()


@router.post("/sensors/readings", status_code=status.HTTP_201_CREATED)
def ingest_sensor_reading(
    payload: SensorReadingRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
):
    machine = db.query(Machine).filter(Machine.id == payload.machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")
    is_abnormal = payload.temperature > 85.0 or payload.vibration > 6.5 or payload.pressure > 145.0
    reading = SensorReading(**payload.model_dump(), is_abnormal=is_abnormal)
    db.add(reading)
    db.commit()
    db.refresh(reading)
    return reading


@router.websocket("/ws/sensors/{machine_id}")
async def stream_simulated_sensors(websocket: WebSocket, machine_id: int):
    await websocket.accept()
    temp, vib, pres, rpm = 68.0, 2.3, 108.0, 1480.0
    try:
        while True:
            temp = round(max(45.0, min(115.0, temp + random.uniform(-0.8, 1.1))), 2)
            vib = round(max(0.5, min(12.0, vib + random.uniform(-0.2, 0.28))), 2)
            pres = round(max(60.0, min(170.0, pres + random.uniform(-1.5, 1.8))), 2)
            rpm = round(max(600.0, min(2800.0, rpm + random.uniform(-25.0, 25.0))), 1)
            await websocket.send_json(
                {
                    "machine_id": machine_id,
                    "temperature": temp,
                    "vibration": vib,
                    "pressure": pres,
                    "rpm": rpm,
                    "data_source": "SIMULATED_STREAM",
                    "recorded_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            await asyncio.sleep(2.0)
    except WebSocketDisconnect:
        return


# ------------------------------------------------------------------------------
# Datasets Upload & Inspection
# ------------------------------------------------------------------------------
@router.post("/datasets/upload", status_code=status.HTTP_201_CREATED)
async def upload_dataset(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
    settings: Settings = Depends(get_settings),
):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv dataset files are permitted.")

    raw_bytes = await file.read()
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    if len(raw_bytes) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File exceeds {settings.MAX_UPLOAD_MB} MB limit.")

    datasets_dir = Path(settings.DATASETS_DIR).resolve()
    datasets_dir.mkdir(parents=True, exist_ok=True)
    safe_name = Path(file.filename).name
    dest = (datasets_dir / safe_name).resolve()
    if not str(dest).startswith(str(datasets_dir)):
        raise HTTPException(status_code=403, detail="Invalid upload path.")

    dest.write_bytes(raw_bytes)
    summary = inspect_csv_dataset(dest)

    ds = Dataset(
        name=safe_name,
        dataset_type=summary["inferred_type"],
        file_path=str(dest),
        row_count=summary["row_count"],
        column_count=summary["column_count"],
        missing_values_count=summary["missing_values_count"],
        duplicate_rows_count=summary["duplicate_rows_count"],
        schema_summary_json=summary,
        uploaded_by_id=current_user.id,
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)
    return ds


@router.get("/datasets")
def list_datasets(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(Dataset).order_by(Dataset.created_at.desc()).all()


@router.get("/datasets/{dataset_id}")
def get_dataset(dataset_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    return ds


# ------------------------------------------------------------------------------
# Model Management & Training
# ------------------------------------------------------------------------------
@router.get("/models")
def list_models(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(ModelVersion).order_by(ModelVersion.trained_at.desc()).all()


@router.post("/models/train", status_code=status.HTTP_201_CREATED)
def train_model(
    payload: TrainModelRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
    settings: Settings = Depends(get_settings),
):
    ds = db.query(Dataset).filter(Dataset.id == payload.dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    df = pd.read_csv(ds.file_path)
    X, y = preprocess_ai4i_dataframe(df)
    trained = train_and_evaluate_classifier(X, y, payload.algorithm, Path(settings.MODELS_DIR))

    mv = ModelVersion(
        model_name=trained.model_name,
        algorithm=trained.algorithm,
        task_type="CLASSIFICATION",
        version_tag=trained.version_tag,
        artifact_path=trained.artifact_path,
        metrics_json=trained.metrics,
        dataset_id=ds.id,
        is_active=True,
    )
    db.add(mv)
    _log_audit(db, current_user.id, "TRAIN_MODEL", "MODEL", trained.version_tag, {"algorithm": trained.algorithm})
    db.commit()
    db.refresh(mv)
    return mv


@router.get("/models/evaluations")
def get_model_evaluations(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    models = db.query(ModelVersion).order_by(ModelVersion.trained_at.desc()).all()
    return [
        {
            "id": m.id,
            "model_name": m.model_name,
            "algorithm": m.algorithm,
            "version_tag": m.version_tag,
            "metrics": m.metrics_json,
            "trained_at": m.trained_at,
        }
        for m in models
    ]


# ------------------------------------------------------------------------------
# Failure Predictions, Anomalies & SHAP Explainability
# ------------------------------------------------------------------------------
@router.post("/predictions/run", status_code=status.HTTP_201_CREATED)
def run_prediction(
    payload: PredictionRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
):
    mv = (
        db.query(ModelVersion).filter(ModelVersion.id == payload.model_version_id).first()
        if payload.model_version_id
        else db.query(ModelVersion).filter(ModelVersion.task_type == "CLASSIFICATION", ModelVersion.is_active.is_(True)).order_by(ModelVersion.trained_at.desc()).first()
    )
    if not mv:
        raise HTTPException(status_code=400, detail="No trained classification model available. Train a model first.")

    features = map_sensor_reading_to_features(
        temperature_c=payload.temperature,
        vibration=payload.vibration,
        pressure=payload.pressure,
        rpm=payload.rpm,
        operating_hours=payload.operating_hours,
    )
    prob, pred_class, confidence, _ = predict_from_artifact(Path(mv.artifact_path), features)
    pred = Prediction(
        machine_id=payload.machine_id,
        model_version_id=mv.id,
        model_name=f"{mv.model_name} ({mv.version_tag})",
        failure_probability=prob,
        predicted_class=pred_class,
        failure_category="High Failure Risk" if pred_class == 1 else "Nominal",
        confidence_score=confidence,
        input_features_json=features,
        data_source=payload.data_source,
    )
    db.add(pred)
    db.commit()
    db.refresh(pred)
    return pred


@router.get("/predictions")
def list_predictions(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(Prediction).order_by(Prediction.created_at.desc()).limit(100).all()


@router.get("/predictions/{prediction_id}")
def get_prediction(prediction_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    pred = db.query(Prediction).filter(Prediction.id == prediction_id).first()
    if not pred:
        raise HTTPException(status_code=404, detail="Prediction not found.")
    return pred


@router.post("/anomalies/detect", status_code=status.HTTP_201_CREATED)
def run_anomaly_detection(
    payload: SensorReadingRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
    settings: Settings = Depends(get_settings),
):
    iso_path = Path(settings.MODELS_DIR) / "isolation_forest.joblib"
    if not iso_path.exists():
        raise HTTPException(status_code=400, detail="Isolation Forest artifact has not been trained yet.")
    result = detect_sensor_anomaly(payload.model_dump(), iso_path)
    event = AnomalyEvent(
        machine_id=payload.machine_id,
        anomaly_score=result["anomaly_score"],
        is_anomaly=result["is_anomaly"],
        severity=result["severity"],
        abnormal_features_json=result["abnormal_features"],
        details=result["note"],
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


@router.get("/anomalies")
def list_anomalies(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(AnomalyEvent).order_by(AnomalyEvent.detected_at.desc()).limit(100).all()


@router.post("/explainability/run", status_code=status.HTTP_201_CREATED)
def run_explainability(
    prediction_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
):
    pred = db.query(Prediction).filter(Prediction.id == prediction_id).first()
    if not pred or not pred.model_version_id:
        raise HTTPException(status_code=404, detail="Prediction or associated model version not found.")
    mv = db.query(ModelVersion).filter(ModelVersion.id == pred.model_version_id).first()
    if not mv:
        raise HTTPException(status_code=404, detail="Model artifact not found.")

    exp_data = compute_shap_explanation(Path(mv.artifact_path), pred.input_features_json)
    explanation = Explanation(
        prediction_id=pred.id,
        shap_values_json=exp_data["shap_values"],
        top_contributors_json=exp_data["top_contributors"],
        base_value=exp_data["base_value"],
        summary_text=exp_data["summary_text"],
    )
    db.add(explanation)
    db.commit()
    db.refresh(explanation)
    return explanation


@router.get("/explainability/{prediction_id}")
def get_explainability(prediction_id: int, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    exp = db.query(Explanation).filter(Explanation.prediction_id == prediction_id).first()
    if not exp:
        raise HTTPException(status_code=404, detail="SHAP explanation not found for this prediction.")
    return exp


# ------------------------------------------------------------------------------
# Digital Twin Endpoints (Isolated from real machine records)
# ------------------------------------------------------------------------------
@router.post("/digital-twin/simulate")
def simulate_digital_twin(
    payload: DigitalTwinRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
    settings: Settings = Depends(get_settings),
):
    baseline = {"temperature": 68.0, "vibration": 2.4, "pressure": 108.0, "rpm": 1480.0}
    session = SimulationSession(
        machine_id=payload.machine_id,
        created_by_id=current_user.id,
        scenario_name=payload.scenario_name,
        speed_multiplier=payload.speed_multiplier,
        status="ACTIVE",
        baseline_json=baseline,
    )
    db.add(session)
    db.flush()

    result = evaluate_digital_twin_scenario(
        temperature=payload.temperature,
        vibration=payload.vibration,
        pressure=payload.pressure,
        rpm=payload.rpm,
        operating_hours=payload.operating_hours,
        baseline=baseline,
        models_dir=Path(settings.MODELS_DIR),
    )

    db.add(
        SimulationReading(
            session_id=session.id,
            temperature=payload.temperature,
            vibration=payload.vibration,
            pressure=payload.pressure,
            rpm=payload.rpm,
            predicted_failure_prob=result["failure_probability"],
            anomaly_score=result["anomaly"]["anomaly_score"],
        )
    )
    db.commit()
    return {"session_id": session.id, **result}


@router.get("/digital-twin/status")
def digital_twin_status(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    latest = db.query(SimulationSession).order_by(SimulationSession.started_at.desc()).first()
    return {"active_session": latest}


@router.post("/digital-twin/reset")
def digital_twin_reset(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
):
    db.query(SimulationSession).filter(SimulationSession.status == "ACTIVE").update(
        {"status": "RESET", "ended_at": datetime.now(timezone.utc)}
    )
    db.commit()
    return {"reset": True}


# ------------------------------------------------------------------------------
# Maintenance Tasks & History
# ------------------------------------------------------------------------------
@router.get("/maintenance/tasks")
def list_maintenance_tasks(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(MaintenanceTask).order_by(MaintenanceTask.created_at.desc()).all()


@router.post("/maintenance/tasks", status_code=status.HTTP_201_CREATED)
def create_maintenance_task(
    payload: MaintenanceTaskCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
):
    task = MaintenanceTask(**payload.model_dump())
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.put("/maintenance/tasks/{task_id}")
def update_maintenance_task(
    task_id: int,
    payload: MaintenanceTaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = db.query(MaintenanceTask).filter(MaintenanceTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Maintenance task not found.")

    if payload.status in {TaskStatus.APPROVED, TaskStatus.REJECTED} and current_user.role == UserRole.MAINTENANCE_TECHNICIAN:
        raise HTTPException(status_code=403, detail="Only Engineers or Admins can approve/reject recommendations.")

    if payload.status is not None:
        task.status = payload.status
        if payload.status == TaskStatus.APPROVED:
            task.approved_by_id = current_user.id
    if payload.assigned_to_id is not None:
        task.assigned_to_id = payload.assigned_to_id

    if payload.action_taken:
        db.add(
            MaintenanceHistory(
                task_id=task.id,
                machine_id=task.machine_id,
                performed_by_id=current_user.id,
                action_taken=payload.action_taken,
                parts_replaced=payload.parts_replaced,
            )
        )
    db.commit()
    db.refresh(task)
    return task


# ------------------------------------------------------------------------------
# Multi-Agent Workflow & Logs
# ------------------------------------------------------------------------------
@router.post("/agents/workflow/run")
def run_agent_workflow(
    payload: WorkflowRunRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
    settings: Settings = Depends(get_settings),
):
    machine = db.query(Machine).filter(Machine.id == payload.machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")

    final_state = execute_multi_agent_pipeline(
        machine_id=machine.id,
        machine_code=machine.machine_code,
        machine_name=machine.name,
        machine_category=machine.category,
        sensor_reading=payload.model_dump(),
        maintenance_history=[],
        models_dir=Path(settings.MODELS_DIR),
        reports_dir=Path(settings.REPORTS_DIR),
    )

    for log in final_state.get("agent_logs", []):
        db.add(
            AgentLog(
                workflow_run_id=final_state["workflow_run_id"],
                machine_id=machine.id,
                agent_name=log["agent_name"],
                step_order=log["step_order"],
                status=log["status"],
                duration_ms=log["duration_ms"],
                output_summary_json=log.get("output_summary", {}),
            )
        )

    report_info = final_state.get("report_result")
    if report_info:
        db.add(
            Report(
                machine_id=machine.id,
                generated_by_id=current_user.id,
                title=f"Multi-Agent Health Report — {machine.machine_code}",
                file_path=report_info["file_path"],
                summary_json={
                    "workflow_run_id": final_state["workflow_run_id"],
                    "workflow_status": final_state.get("workflow_status"),
                },
            )
        )
    db.commit()
    return final_state


@router.get("/agents/logs")
def list_agent_logs(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(AgentLog).order_by(AgentLog.executed_at.desc()).limit(100).all()


# ------------------------------------------------------------------------------
# Reports & PDF Download
# ------------------------------------------------------------------------------
@router.post("/reports/generate", status_code=status.HTTP_201_CREATED)
def create_report(
    machine_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.ENGINEER)),
    settings: Settings = Depends(get_settings),
):
    machine = db.query(Machine).filter(Machine.id == machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")
    reports_dir = Path(settings.REPORTS_DIR).resolve()
    pdf_path = reports_dir / f"sentinelai_report_{machine.machine_code}_{int(datetime.now(timezone.utc).timestamp())}.pdf"
    generate_equipment_pdf_report(
        pdf_path,
        {
            "machine_code": machine.machine_code,
            "machine_name": machine.name,
            "workflow_run_id": "manual-export",
        },
    )
    report = Report(
        machine_id=machine.id,
        generated_by_id=current_user.id,
        title=f"Equipment Health Summary — {machine.machine_code}",
        file_path=str(pdf_path),
        summary_json={"status": machine.status.value},
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return report


@router.get("/reports")
def list_reports(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(Report).order_by(Report.created_at.desc()).all()


@router.get("/reports/{report_id}/download")
def download_report(
    report_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
):
    report = db.query(Report).filter(Report.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found.")
    reports_dir = Path(settings.REPORTS_DIR).resolve()
    target = Path(report.file_path).resolve()
    if not str(target).startswith(str(reports_dir)) or not target.exists():
        raise HTTPException(status_code=404, detail="Report file missing on server.")
    return FileResponse(path=str(target), filename=target.name, media_type="application/pdf")


# ------------------------------------------------------------------------------
# Groq AI Assistant (Grounded strictly on SentinelAI DB records)
# ------------------------------------------------------------------------------
@router.post("/assistant/chat")
async def chat_with_assistant(
    payload: AssistantChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conv = (
        db.query(AIConversation)
        .filter(AIConversation.id == payload.conversation_id, AIConversation.user_id == current_user.id)
        .first()
        if payload.conversation_id
        else None
    )
    if conv is None:
        conv = AIConversation(user_id=current_user.id, title=payload.message[:60])
        db.add(conv)
        db.flush()

    db.add(AIMessage(conversation_id=conv.id, role="user", content=payload.message))

    machines = db.query(Machine).limit(10).all()
    recent_preds = db.query(Prediction).order_by(Prediction.created_at.desc()).limit(5).all()
    recent_anoms = db.query(AnomalyEvent).order_by(AnomalyEvent.detected_at.desc()).limit(5).all()

    grounded = build_grounded_context_summary(
        {
            "machines": [{"id": m.id, "code": m.machine_code, "status": m.status.value} for m in machines],
            "recent_predictions": [
                {"machine_id": p.machine_id, "prob": p.failure_probability, "model": p.model_name}
                for p in recent_preds
            ],
            "recent_anomalies": [
                {"machine_id": a.machine_id, "severity": a.severity, "score": a.anomaly_score}
                for a in recent_anoms
            ],
        }
    )

    system_prompt = (
        "You are SentinelAI's industrial diagnostic assistant. Answer strictly using the verified "
        "SentinelAI records provided below. Never fabricate measurements, predictions, or maintenance logs."
    )
    reply = await generate_groq_completion(
        system_prompt=system_prompt,
        user_prompt=f"Verified Records:\n{grounded}\n\nUser Question:\n{payload.message}",
    )

    assistant_msg = AIMessage(
        conversation_id=conv.id,
        role="assistant",
        content=reply["content"],
        model_used=reply["model"],
    )
    db.add(assistant_msg)
    db.commit()
    return {"conversation_id": conv.id, "reply": reply["content"], "model_used": reply["model"]}


@router.get("/assistant/history")
def get_assistant_history(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    convs = (
        db.query(AIConversation)
        .filter(AIConversation.user_id == current_user.id)
        .order_by(AIConversation.created_at.desc())
        .all()
    )
    return [
        {
            "id": c.id,
            "title": c.title,
            "created_at": c.created_at,
            "messages": [{"role": m.role, "content": m.content, "model_used": m.model_used} for m in c.messages],
        }
        for c in convs
    ]
