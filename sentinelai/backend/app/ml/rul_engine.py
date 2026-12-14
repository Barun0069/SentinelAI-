from pathlib import Path
from typing import Any, Dict
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, root_mean_squared_error
from sklearn.model_selection import GroupShuffleSplit

from app.ml.preprocessing import preprocess_cmapss_dataframe


def train_cmapss_rul_model(
    df_cmapss: pd.DataFrame,
    save_path: Path,
    max_rul_cap: int = 125,
) -> Dict[str, Any]:
    """Train an independent NASA C-MAPSS RUL regression model grouped strictly by engine unit_id.

    Kept completely separate from AI4I failure classification models.
    """
    if "unit_id" not in df_cmapss.columns:
        raise ValueError("C-MAPSS dataframe must contain 'unit_id' for engine-level splitting.")

    X, y = preprocess_cmapss_dataframe(df_cmapss, max_rul_cap=max_rul_cap)
    groups = df_cmapss["unit_id"]

    splitter = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
    train_idx, test_idx = next(splitter.split(X, y, groups=groups))

    X_train, X_test = X.iloc[train_idx], X.iloc[test_idx]
    y_train, y_test = y.iloc[train_idx], y.iloc[test_idx]

    regressor = RandomForestRegressor(
        n_estimators=180,
        max_depth=14,
        random_state=42,
        n_jobs=-1,
    )
    regressor.fit(X_train, y_train)
    preds = regressor.predict(X_test)

    mae = float(mean_absolute_error(y_test, preds))
    rmse = float(root_mean_squared_error(y_test, preds))

    save_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "model": regressor,
            "feature_names": list(X.columns),
            "max_rul_cap": max_rul_cap,
            "mae": mae,
            "rmse": rmse,
        },
        save_path,
    )

    sample_n = min(40, len(y_test))
    comparison = [
        {
            "index": int(i),
            "actual_rul": round(float(y_test.iloc[i]), 2),
            "predicted_rul": round(float(preds[i]), 2),
        }
        for i in range(sample_n)
    ]

    return {
        "mae_cycles": round(mae, 3),
        "rmse_cycles": round(rmse, 3),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "max_rul_cap": max_rul_cap,
        "comparison_sample": comparison,
        "limitations": (
            "RUL estimates are expressed in operating cycles under NASA C-MAPSS turbofan run-to-failure "
            "assumptions and must not be interpreted as exact calendar timestamps on unrelated equipment."
        ),
    }
