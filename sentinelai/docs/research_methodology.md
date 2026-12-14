# SentinelAI — Research Methodology & Experimental Protocol

## Experimental Design (Experiments 1–7)
All experiments use fixed random seed `42`, stratified or engine-grouped splitting (`GroupShuffleSplit` by `unit_id` for NASA C-MAPSS), and strict separation between datasets (`AI4I 2020` classification vs. `C-MAPSS` RUL regression).

1. **Experiment 1 (Supervised Classification)**: Benchmarks Logistic Regression, Random Forest, Gradient Boosting, and XGBoost on AI4I 2020 using Accuracy, Precision, Recall, F1-score, ROC-AUC, Precision-Recall curves, and Confusion Matrices with class-imbalance weighting (`class_weight="balanced"`, `scale_pos_weight`).
2. **Experiment 2 (Unsupervised Anomaly Detection)**: Evaluates Isolation Forest trained on nominal operating envelopes and explicitly separates statistical anomaly alerts from confirmed equipment failure.
3. **Experiment 3 (Generalization Under Unseen Conditions)**: Evaluates cross-condition holdout performance across distinct operating regimes.
4. **Experiment 4 (Sequential Deep Learning)**: Investigates PyTorch LSTM sliding-window sequence classification (`window_size=12`) with chronological splits to prevent temporal leakage.
5. **Experiment 5 (Remaining Useful Life)**: Evaluates Random Forest RUL regression on NASA C-MAPSS (`FD001`) using MAE and RMSE in operating cycles capped at `125` cycles.
6. **Experiment 6 (Explainable AI)**: Computes exact `shap.TreeExplainer` and `shap.LinearExplainer` attributions for model transparency.
7. **Experiment 7 (Multi-Agent Latency & Reliability)**: Measures end-to-end LangGraph six-agent execution latency and verifies deterministic ML continuity when Groq Cloud API is offline.

## Documented Limitations
- Simulated real-time sensor readings and 2D Digital Twin scenarios are synthetic decision-support data, not calibrated physical plant telemetry.
- C-MAPSS RUL estimates are measured in turbofan operating cycles and cannot be extrapolated as exact wall-clock failure timestamps on unrelated rotating machinery.
