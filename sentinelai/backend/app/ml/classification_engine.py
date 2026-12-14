from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import time
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

RANDOM_SEED = 42

DEFAULT_FEATURE_ORDER = [
    "air_temperature_k",
    "process_temperature_k",
    "rotational_speed_rpm",
    "torque_nm",
    "tool_wear_min",
    "temp_delta_k",
    "mechanical_power_w",
]


@dataclass
class TrainedModelResult:
    model_name: str
    algorithm: str
    version_tag: str
    artifact_path: str
    metrics: Dict[str, Any]
    feature_names: List[str]


def _build_estimator(algorithm: str, pos_weight: float):
    if algorithm == "logistic_regression":
        return Pipeline(
            [
                ("scaler", StandardScaler()),
                (
                    "clf",
                    LogisticRegression(
                        max_iter=1000,
                        class_weight="balanced",
                        random_state=RANDOM_SEED,
                    ),
                ),
            ]
        )
    if algorithm == "random_forest":
        return RandomForestClassifier(
            n_estimators=200,
            max_depth=12,
            class_weight="balanced",
            random_state=RANDOM_SEED,
            n_jobs=-1,
        )
    if algorithm == "gradient_boosting":
        return GradientBoostingClassifier(
            n_estimators=150,
            learning_rate=0.08,
            max_depth=4,
            random_state=RANDOM_SEED,
        )
    if algorithm == "xgboost":
        return XGBClassifier(
            n_estimators=200,
            max_depth=5,
            learning_rate=0.08,
            scale_pos_weight=pos_weight,
            eval_metric="logloss",
            random_state=RANDOM_SEED,
        )
    raise ValueError(f"Unsupported classification algorithm: {algorithm}")


def train_and_evaluate_classifier(
    X: pd.DataFrame,
    y: pd.Series,
    algorithm: str,
    models_dir: Path,
    version_tag: Optional[str] = None,
) -> TrainedModelResult:
    """Train a failure classification model with strict train/test separation to avoid leakage."""
    models_dir.mkdir(parents=True, exist_ok=True)
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, stratify=y, random_state=RANDOM_SEED
    )

    neg_count = max(int((y_train == 0).sum()), 1)
    pos_count = max(int((y_train == 1).sum()), 1)
    pos_weight = neg_count / pos_count

    estimator = _build_estimator(algorithm, pos_weight)
    start_t = time.perf_counter()
    estimator.fit(X_train, y_train)
    train_seconds = round(time.perf_counter() - start_t, 4)

    y_pred = estimator.predict(X_test)
    y_prob = estimator.predict_proba(X_test)[:, 1]

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_SEED)
    cv_f1 = cross_val_score(estimator, X_train, y_train, cv=cv, scoring="f1")

    pr_precision, pr_recall, _ = precision_recall_curve(y_test, y_prob)
    step = max(len(pr_precision) // 20, 1)

    metrics = {
        "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
        "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y_test, y_prob)), 4),
        "cv_f1_mean": round(float(cv_f1.mean()), 4),
        "cv_f1_std": round(float(cv_f1.std()), 4),
        "confusion_matrix": confusion_matrix(y_test, y_pred).tolist(),
        "pr_curve_sample": [
            {"recall": round(float(r), 4), "precision": round(float(p), 4)}
            for p, r in zip(pr_precision[::step], pr_recall[::step])
        ],
        "training_time_sec": train_seconds,
        "train_samples": int(len(X_train)),
        "test_samples": int(len(X_test)),
        "positive_rate_test": round(float(y_test.mean()), 4),
    }

    tag = version_tag or datetime.now(timezone.utc).strftime("v%Y%m%d_%H%M%S")
    artifact_file = models_dir / f"{algorithm}_{tag}.joblib"
    joblib.dump(
        {
            "model": estimator,
            "algorithm": algorithm,
            "version_tag": tag,
            "feature_names": list(X.columns),
            "metrics": metrics,
        },
        artifact_file,
    )

    return TrainedModelResult(
        model_name=f"sentinel_{algorithm}",
        algorithm=algorithm,
        version_tag=tag,
        artifact_path=str(artifact_file),
        metrics=metrics,
        feature_names=list(X.columns),
    )


def map_sensor_reading_to_features(
    temperature_c: float,
    vibration: float,
    pressure: float,
    rpm: float,
    operating_hours: float,
) -> Dict[str, float]:
    """Map industrial sensor readings into AI4I-compatible engineering features."""
    air_temp_k = 298.15 + max(temperature_c - 65.0, 0.0) * 0.15
    process_temp_k = temperature_c + 273.15
    torque_nm = max(10.0, pressure * 0.45 + vibration * 6.0)
    tool_wear_min = min(operating_hours * 0.05, 250.0)
    temp_delta_k = process_temp_k - air_temp_k
    mechanical_power_w = torque_nm * rpm * (2.0 * np.pi / 60.0)
    return {
        "air_temperature_k": round(air_temp_k, 4),
        "process_temperature_k": round(process_temp_k, 4),
        "rotational_speed_rpm": round(rpm, 4),
        "torque_nm": round(torque_nm, 4),
        "tool_wear_min": round(tool_wear_min, 4),
        "temp_delta_k": round(temp_delta_k, 4),
        "mechanical_power_w": round(mechanical_power_w, 4),
    }


def predict_from_artifact(
    artifact_path: Path,
    features: Dict[str, float],
) -> Tuple[float, int, float, str]:
    """Run deterministic inference from a persisted joblib classifier artifact."""
    bundle = joblib.load(artifact_path)
    model = bundle["model"]
    feature_names: List[str] = bundle["feature_names"]
    row = pd.DataFrame([[features[name] for name in feature_names]], columns=feature_names)
    prob = float(model.predict_proba(row)[0, 1])
    pred_class = int(prob >= 0.5)
    # Confidence reflects distance from the 0.5 decision boundary
    confidence = round(float(abs(prob - 0.5) * 2.0), 4)
    return round(prob, 4), pred_class, confidence, bundle["version_tag"]
