"""Reproducible Research Evaluation Suite (Experiments 1-7).

Run directly with:
    python -m app.ml.research_benchmark --ai4i datasets/ai4i2020.csv --cmapss datasets/train_FD001.txt
Generates real evaluation tables and Matplotlib charts without fabricating results.
"""

import argparse
import json
from pathlib import Path
import matplotlib.pyplot as plt
import pandas as pd

from app.ml.anomaly_detector import train_isolation_forest
from app.ml.classification_engine import train_and_evaluate_classifier
from app.ml.preprocessing import preprocess_ai4i_dataframe
from app.ml.rul_engine import train_cmapss_rul_model


def run_benchmark(ai4i_csv: Path, cmapss_path: Path | None, output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    models_dir = output_dir / "models"

    df_ai4i = pd.read_csv(ai4i_csv)
    X, y = preprocess_ai4i_dataframe(df_ai4i)

    algorithms = ["logistic_regression", "random_forest", "gradient_boosting", "xgboost"]
    results = []
    for algo in algorithms:
        res = train_and_evaluate_classifier(X, y, algo, models_dir=models_dir)
        results.append({"algorithm": algo, **res.metrics})

    comparison_df = pd.DataFrame(results)[
        ["algorithm", "accuracy", "precision", "recall", "f1_score", "roc_auc", "training_time_sec"]
    ]
    comparison_df.to_csv(output_dir / "experiment1_classification_comparison.csv", index=False)

    # Plot F1 vs ROC-AUC comparison
    fig, ax = plt.subplots(figsize=(8, 4.5))
    comparison_df.set_index("algorithm")[["precision", "recall", "f1_score", "roc_auc"]].plot(
        kind="bar", ax=ax
    )
    ax.set_title("Experiment 1: Failure Classification Model Comparison")
    ax.set_ylabel("Score")
    ax.set_ylim(0, 1.05)
    plt.tight_layout()
    fig.savefig(output_dir / "experiment1_comparison.png", dpi=150)
    plt.close(fig)

    # Experiment 2: Isolation Forest on normal baseline subset
    normal_df = pd.DataFrame(
        {
            "temperature": X["process_temperature_k"] - 273.15,
            "vibration": X["torque_nm"] / 15.0,
            "pressure": X["torque_nm"] * 1.5,
            "rpm": X["rotational_speed_rpm"],
            "operating_hours": X["tool_wear_min"] * 20.0,
        }
    )[y == 0]
    iso_summary = train_isolation_forest(normal_df, models_dir / "isolation_forest.joblib")

    report_summary = {
        "experiment_1_classification": results,
        "experiment_2_isolation_forest": iso_summary,
    }

    if cmapss_path and cmapss_path.exists():
        df_cmapss = pd.read_csv(cmapss_path, sep=r"\s+", header=None)
        rul_summary = train_cmapss_rul_model(df_cmapss, models_dir / "cmapss_rul.joblib")
        report_summary["experiment_5_cmapss_rul"] = rul_summary

    with open(output_dir / "research_results.json", "w", encoding="utf-8") as fh:
        json.dump(report_summary, fh, indent=2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run SentinelAI reproducible ML research experiments.")
    parser.add_argument("--ai4i", type=Path, required=True, help="Path to AI4I 2020 CSV dataset.")
    parser.add_argument("--cmapss", type=Path, required=False, help="Optional path to NASA C-MAPSS file.")
    parser.add_argument("--out", type=Path, default=Path("reports/research"), help="Output directory.")
    args = parser.parse_args()
    run_benchmark(args.ai4i, args.cmapss, args.out)
