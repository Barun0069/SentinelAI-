from pathlib import Path
from typing import Dict, List, Tuple
import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader, TensorDataset

torch.manual_seed(42)
np.random.seed(42)


class SensorSequenceLSTM(nn.Module):
    """PyTorch LSTM network for sequential multi-sensor failure risk analysis."""

    def __init__(self, input_size: int = 5, hidden_size: int = 32, num_layers: int = 2, dropout: float = 0.2):
        super().__init__()
        self.lstm = nn.LSTM(
            input_size=input_size,
            hidden_size=hidden_size,
            num_layers=num_layers,
            batch_first=True,
            dropout=dropout if num_layers > 1 else 0.0,
        )
        self.classifier = nn.Sequential(
            nn.Linear(hidden_size, 16),
            nn.ReLU(),
            nn.Linear(16, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        lstm_out, _ = self.lstm(x)
        last_hidden = lstm_out[:, -1, :]
        return self.classifier(last_hidden).squeeze(-1)


def create_sliding_windows(
    sequences: np.ndarray,
    labels: np.ndarray,
    window_size: int = 12,
) -> Tuple[np.ndarray, np.ndarray]:
    """Convert chronological sensor readings into fixed-length sequence windows."""
    X_windows: List[np.ndarray] = []
    y_windows: List[float] = []
    for idx in range(window_size, len(sequences) + 1):
        X_windows.append(sequences[idx - window_size : idx])
        y_windows.append(float(labels[idx - 1]))
    return np.array(X_windows, dtype=np.float32), np.array(y_windows, dtype=np.float32)


def train_lstm_sequence_model(
    X_windows: np.ndarray,
    y_windows: np.ndarray,
    save_path: Path,
    epochs: int = 15,
    batch_size: int = 32,
    lr: float = 1e-3,
) -> Dict[str, float]:
    """Train the LSTM sequence classifier chronologically and persist weights + normalization stats."""
    split_idx = int(len(X_windows) * 0.8)
    X_train, X_val = X_windows[:split_idx], X_windows[split_idx:]
    y_train, y_val = y_windows[:split_idx], y_windows[split_idx:]

    mean = X_train.mean(axis=(0, 1), keepdims=True)
    std = np.where(X_train.std(axis=(0, 1), keepdims=True) < 1e-6, 1.0, X_train.std(axis=(0, 1), keepdims=True))

    X_train_norm = (X_train - mean) / std
    X_val_norm = (X_val - mean) / std

    train_loader = DataLoader(
        TensorDataset(torch.from_numpy(X_train_norm), torch.from_numpy(y_train)),
        batch_size=batch_size,
        shuffle=False,
    )

    device = torch.device("cpu")
    model = SensorSequenceLSTM(input_size=X_windows.shape[-1]).to(device)
    pos_count = max(float(y_train.sum()), 1.0)
    neg_count = max(float(len(y_train) - y_train.sum()), 1.0)
    criterion = nn.BCEWithLogitsLoss(pos_weight=torch.tensor([neg_count / pos_count], device=device))
    optimizer = torch.optim.Adam(model.parameters(), lr=lr)

    model.train()
    final_loss = 0.0
    for _ in range(epochs):
        epoch_loss = 0.0
        for batch_x, batch_y in train_loader:
            optimizer.zero_grad()
            logits = model(batch_x)
            loss = criterion(logits, batch_y)
            loss.backward()
            optimizer.step()
            epoch_loss += float(loss.item()) * len(batch_x)
        final_loss = epoch_loss / max(len(X_train_norm), 1)

    model.eval()
    with torch.no_grad():
        val_logits = model(torch.from_numpy(X_val_norm))
        val_probs = torch.sigmoid(val_logits).numpy()
        val_preds = (val_probs >= 0.5).astype(int)
        val_accuracy = float((val_preds == y_val.astype(int)).mean()) if len(y_val) > 0 else 0.0

    save_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "state_dict": model.state_dict(),
            "input_size": int(X_windows.shape[-1]),
            "mean": mean.tolist(),
            "std": std.tolist(),
        },
        save_path,
    )
    return {
        "final_train_loss": round(final_loss, 4),
        "val_accuracy": round(val_accuracy, 4),
        "train_windows": int(len(X_train)),
        "val_windows": int(len(X_val)),
    }
