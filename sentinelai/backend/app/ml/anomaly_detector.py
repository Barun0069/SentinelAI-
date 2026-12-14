from pathlib import Path
from typing import Any, Dict, List
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

ANOMALY_FEATURES = ["temperature", "vibration", "pressure", "rpm", "operating_hours"]


def train_isolation_forest(
    df_normal: pd.DataFrame,
    artifact_path: Path,
    contamination: float = 0.05,
) -> Dict[str, Any]:
    """Fit an unsupervised Isolation Forest model on baseline sensor distributions."""
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(df_normal[ANOMALY_FEATURES])
    iso = IsolationForest(
        n_estimators=200,
        contamination=contamination,
        random_state=42,
    )
    iso.fit(X_scaled)

    feature_means = df_normal[ANOMALY_FEATURES].mean().to_dict()
    feature_stds = df_normal[ANOMALY_FEATURES].std(ddof=0).replace(0, 1.0).to_dict()

    artifact_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "scaler": scaler,
            "model": iso,
            "features": ANOMALY_FEATURES,
            "feature_means": feature_means,
            "feature_stds": feature_stds,
        },
        artifact_path,
    )
    return {
        "samples_fitted": int(len(df_normal)),
        "contamination": contamination,
        "artifact_path": str(artifact_path),
    }


def detect_sensor_anomaly(
    reading: Dict[str, float],
    artifact_path: Path,
) -> Dict[str, Any]:
    """Evaluate a sensor observation for anomalous behavior.

    Note: Anomaly detection identifies statistical novelty relative to baseline
    operating envelopes and is distinct from confirmed equipment failure.
    """
    bundle = joblib.load(artifact_path)
    scaler: StandardScaler = bundle["scaler"]
    iso: IsolationForest = bundle["model"]
    means: Dict[str, float] = bundle["feature_means"]
    stds: Dict[str, float] = bundle["feature_stds"]

    row = pd.DataFrame([[reading[f] for f in ANOMALY_FEATURES]], columns=ANOMALY_FEATURES)
    X_scaled = scaler.transform(row)
    decision_score = float(iso.decision_function(X_scaled)[0])
    raw_pred = int(iso.predict(X_scaled)[0])  # -1 = anomaly, 1 = normal

    # Convert decision_function into a 0..1 anomaly intensity score
    anomaly_intensity = float(np.clip(0.5 - decision_score, 0.0, 1.0))

    abnormal_features: List[str] = []
    z_scores: Dict[str, float] = {}
    for feat in ANOMALY_FEATURES:
        z = abs((reading[feat] - means[feat]) / max(stds[feat], 1e-6))
        z_scores[feat] = round(float(z), 3)
        if z >= 2.2:
            abnormal_features.append(feat)

    is_anomaly = raw_pred == -1 or len(abnormal_features) > 0
    if not is_anomaly:
        severity = "NORMAL"
    elif anomaly_intensity >= 0.7 or len(abnormal_features) >= 3:
        severity = "HIGH"
    elif anomaly_intensity >= 0.55 or len(abnormal_features) >= 2:
        severity = "MEDIUM"
    else:
        severity = "LOW"

    return {
        "is_anomaly": bool(is_anomaly),
        "anomaly_score": round(anomaly_intensity, 4),
        "raw_decision_score": round(decision_score, 4),
        "severity": severity,
        "abnormal_features": abnormal_features,
        "feature_z_scores": z_scores,
        "note": "Statistical anomaly score only; confirm failure risk via supervised classification.",
    }
