from pathlib import Path
from typing import Any, Dict

from app.ml.anomaly_detector import detect_sensor_anomaly
from app.ml.classification_engine import map_sensor_reading_to_features, predict_from_artifact


def evaluate_digital_twin_scenario(
    temperature: float,
    vibration: float,
    pressure: float,
    rpm: float,
    operating_hours: float,
    baseline: Dict[str, float],
    models_dir: Path,
) -> Dict[str, Any]:
    """Run decision-support 2D Digital Twin simulation isolated from actual machine records."""
    engineered = map_sensor_reading_to_features(
        temperature_c=temperature,
        vibration=vibration,
        pressure=pressure,
        rpm=rpm,
        operating_hours=operating_hours,
    )

    classifiers = sorted(
        [
            p
            for p in models_dir.glob("*.joblib")
            if "isolation_forest" not in p.name and "cmapss" not in p.name
        ],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )

    if classifiers:
        prob, pred_class, confidence, version_tag = predict_from_artifact(classifiers[0], engineered)
        model_used = f"{classifiers[0].stem} ({version_tag})"
    else:
        # Deterministic thermal/vibration risk envelope when no artifact has been trained yet
        temp_risk = max((temperature - 75.0) / 45.0, 0.0)
        vib_risk = max((vibration - 4.0) / 8.0, 0.0)
        prob = round(min(0.08 + 0.45 * temp_risk + 0.42 * vib_risk, 0.99), 4)
        pred_class = int(prob >= 0.5)
        confidence = round(abs(prob - 0.5) * 2.0, 4)
        model_used = "envelope-baseline (train ML model in Model Management for learned inference)"

    iso_path = models_dir / "isolation_forest.joblib"
    if iso_path.exists():
        anomaly = detect_sensor_anomaly(
            {
                "temperature": temperature,
                "vibration": vibration,
                "pressure": pressure,
                "rpm": rpm,
                "operating_hours": operating_hours,
            },
            iso_path,
        )
    else:
        abnormal = [
            name
            for name, cond in [
                ("temperature", temperature > 85.0),
                ("vibration", vibration > 6.5),
                ("pressure", pressure > 145.0 or pressure < 70.0),
                ("rpm", rpm > 2400.0 or rpm < 600.0),
            ]
            if cond
        ]
        anomaly = {
            "is_anomaly": len(abnormal) > 0,
            "anomaly_score": round(min(0.15 + 0.22 * len(abnormal), 0.98), 4),
            "severity": "HIGH" if len(abnormal) >= 3 else "MEDIUM" if len(abnormal) == 2 else "LOW" if len(abnormal) == 1 else "NORMAL",
            "abnormal_features": abnormal,
        }

    health_status = "CRITICAL" if prob >= 0.7 or anomaly["severity"] == "HIGH" else "WARNING" if prob >= 0.4 or anomaly["is_anomaly"] else "HEALTHY"

    return {
        "is_simulated": True,
        "disclaimer": "Decision-support simulation only; not a validated physical equipment measurement.",
        "simulated_sensors": {
            "temperature": temperature,
            "vibration": vibration,
            "pressure": pressure,
            "rpm": rpm,
            "operating_hours": operating_hours,
        },
        "baseline_delta": {
            "temperature_delta": round(temperature - baseline.get("temperature", 68.0), 2),
            "vibration_delta": round(vibration - baseline.get("vibration", 2.4), 2),
            "pressure_delta": round(pressure - baseline.get("pressure", 108.0), 2),
            "rpm_delta": round(rpm - baseline.get("rpm", 1480.0), 2),
        },
        "failure_probability": prob,
        "predicted_class": pred_class,
        "confidence_score": confidence,
        "model_used": model_used,
        "anomaly": anomaly,
        "health_status": health_status,
    }
