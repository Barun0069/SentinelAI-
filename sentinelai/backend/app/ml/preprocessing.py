from pathlib import Path
from typing import Any, Dict, List, Tuple
import numpy as np
import pandas as pd

AI4I_FEATURE_COLUMNS = [
    "air_temperature_k",
    "process_temperature_k",
    "rotational_speed_rpm",
    "torque_nm",
    "tool_wear_min",
]

AI4I_CANONICAL_RENAMES = {
    "Air temperature [K]": "air_temperature_k",
    "Process temperature [K]": "process_temperature_k",
    "Rotational speed [rpm]": "rotational_speed_rpm",
    "Torque [Nm]": "torque_nm",
    "Tool wear [min]": "tool_wear_min",
    "Machine failure": "machine_failure",
    "TWF": "twf",
    "HDF": "hdf",
    "PWF": "pwf",
    "OSF": "osf",
    "RNF": "rnf",
}


def inspect_csv_dataset(file_path: Path) -> Dict[str, Any]:
    """Inspect an uploaded CSV dataset for schema, missing values, duplicates, and stats."""
    df = pd.read_csv(file_path)
    missing_by_col = {col: int(df[col].isna().sum()) for col in df.columns}
    duplicate_count = int(df.duplicated().sum())
    numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()

    stats: Dict[str, Dict[str, float]] = {}
    for col in numeric_cols[:12]:
        series = df[col].dropna()
        if len(series) > 0:
            stats[col] = {
                "mean": round(float(series.mean()), 4),
                "std": round(float(series.std(ddof=0)), 4),
                "min": round(float(series.min()), 4),
                "max": round(float(series.max()), 4),
            }

    inferred_type = "CUSTOM"
    if {"Air temperature [K]", "Process temperature [K]", "Machine failure"}.issubset(df.columns):
        inferred_type = "AI4I_2020"
    elif {"unit_id", "cycle"}.issubset(df.columns) or len(df.columns) == 26:
        inferred_type = "CMAPSS"

    return {
        "row_count": int(len(df)),
        "column_count": int(len(df.columns)),
        "columns": [str(c) for c in df.columns],
        "dtypes": {str(c): str(t) for c, t in df.dtypes.items()},
        "missing_values_count": int(sum(missing_by_col.values())),
        "missing_by_column": missing_by_col,
        "duplicate_rows_count": duplicate_count,
        "inferred_type": inferred_type,
        "numeric_summary": stats,
        "preview_rows": df.head(10).fillna("").to_dict(orient="records"),
    }


def preprocess_ai4i_dataframe(df: pd.DataFrame) -> Tuple[pd.DataFrame, pd.Series]:
    """Dedicated preprocessing pipeline for UCI AI4I 2020 predictive maintenance data.

    Keeps AI4I features isolated from NASA C-MAPSS to prevent cross-domain schema leakage.
    """
    renamed = df.rename(columns=AI4I_CANONICAL_RENAMES).copy()
    missing_cols = [c for c in AI4I_FEATURE_COLUMNS + ["machine_failure"] if c not in renamed.columns]
    if missing_cols:
        raise ValueError(f"AI4I dataset missing required columns: {missing_cols}")

    renamed = renamed.drop_duplicates()
    for col in AI4I_FEATURE_COLUMNS:
        renamed[col] = pd.to_numeric(renamed[col], errors="coerce")
        renamed[col] = renamed[col].fillna(renamed[col].median())

    # Physical domain features without label leakage
    renamed["temp_delta_k"] = renamed["process_temperature_k"] - renamed["air_temperature_k"]
    renamed["mechanical_power_w"] = (
        renamed["torque_nm"] * renamed["rotational_speed_rpm"] * (2.0 * np.pi / 60.0)
    )

    feature_cols = AI4I_FEATURE_COLUMNS + ["temp_delta_k", "mechanical_power_w"]
    X = renamed[feature_cols]
    y = renamed["machine_failure"].astype(int)
    return X, y


def preprocess_cmapss_dataframe(df: pd.DataFrame, max_rul_cap: int = 125) -> Tuple[pd.DataFrame, pd.Series]:
    """Dedicated preprocessing pipeline for NASA C-MAPSS turbofan degradation data."""
    working = df.copy()
    if "unit_id" not in working.columns or "cycle" not in working.columns:
        if len(working.columns) >= 26:
            cols = ["unit_id", "cycle", "op_setting_1", "op_setting_2", "op_setting_3"] + [
                f"sensor_{i}" for i in range(1, len(working.columns) - 4)
            ]
            working.columns = cols[: len(working.columns)]
        else:
            raise ValueError("C-MAPSS dataset must include unit_id and cycle columns.")

    max_cycles = working.groupby("unit_id")["cycle"].transform("max")
    rul = (max_cycles - working["cycle"]).clip(upper=max_rul_cap)

    drop_cols = ["unit_id", "cycle"]
    feature_df = working.drop(columns=[c for c in drop_cols if c in working.columns]).select_dtypes(include=[np.number])
    # Drop zero-variance sensors that provide no degradation signal
    non_constant = [c for c in feature_df.columns if feature_df[c].std() > 1e-6]
    return feature_df[non_constant], rul
