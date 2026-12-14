from pathlib import Path
from typing import Any, Dict, List
import joblib
import numpy as np
import pandas as pd
import shap


def compute_shap_explanation(
    artifact_path: Path,
    features: Dict[str, float],
    background_df: pd.DataFrame | None = None,
) -> Dict[str, Any]:
    """Compute exact SHAP local feature contributions from the trained ML artifact.

    Never fabricates SHAP values; values come directly from shap.TreeExplainer / LinearExplainer.
    """
    bundle = joblib.load(artifact_path)
    model = bundle["model"]
    algorithm: str = bundle["algorithm"]
    feature_names: List[str] = bundle["feature_names"]

    row = pd.DataFrame([[features[name] for name in feature_names]], columns=feature_names)

    if algorithm in {"random_forest", "gradient_boosting", "xgboost"}:
        explainer = shap.TreeExplainer(model)
        shap_raw = explainer.shap_values(row)
        # Handle binary tree outputs across sklearn / xgboost versions
        if isinstance(shap_raw, list):
            values = np.asarray(shap_raw[1])[0]
            base_val = float(np.asarray(explainer.expected_value[1]).item())
        elif np.ndim(shap_raw) == 3:
            values = np.asarray(shap_raw)[0, :, 1]
            ev = np.asarray(explainer.expected_value)
            base_val = float(ev[1] if ev.size > 1 else ev.item())
        else:
            values = np.asarray(shap_raw)[0]
            ev = np.asarray(explainer.expected_value)
            base_val = float(ev[0] if ev.size > 1 else ev.item())
    else:
        bg = background_df[feature_names] if background_df is not None else row
        scaler = model.named_steps["scaler"]
        clf = model.named_steps["clf"]
        explainer = shap.LinearExplainer(clf, scaler.transform(bg))
        values = np.asarray(explainer.shap_values(scaler.transform(row)))[0]
        base_val = float(np.asarray(explainer.expected_value).item())

    shap_dict = {name: round(float(val), 5) for name, val in zip(feature_names, values)}
    contributors = sorted(
        [
            {
                "feature": name,
                "value": round(float(features[name]), 4),
                "shap_value": round(float(val), 5),
                "direction": "increases_risk" if val >= 0 else "decreases_risk",
            }
            for name, val in zip(feature_names, values)
        ],
        key=lambda item: abs(item["shap_value"]),
        reverse=True,
    )

    top_three = contributors[:3]
    summary_parts = [
        f"{item['feature']} ({'+' if item['shap_value'] >= 0 else ''}{item['shap_value']:.4f})"
        for item in top_three
    ]
    summary_text = (
        f"SHAP local attribution ({algorithm}): primary drivers are "
        + ", ".join(summary_parts)
        + "."
    )

    return {
        "algorithm": algorithm,
        "base_value": round(base_val, 5),
        "shap_values": shap_dict,
        "top_contributors": contributors,
        "summary_text": summary_text,
    }
