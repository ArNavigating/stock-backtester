from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score

FEATURE_COLUMNS = [
    "ret_5d",
    "ret_20d",
    "rsi_14",
    "sma_ratio",
    "vol_surge",
    "atr_pct",
    "macd_hist",
    "bb_pct",
]
TRAIN_FRACTION = 0.70
MIN_ROWS = 120


def _prepare_ohlcv(df: pd.DataFrame) -> pd.DataFrame:
    """Clean and standardize yfinance OHLCV columns."""
    if not isinstance(df, pd.DataFrame) or df.empty:
        raise ValueError("No historical market data returned for this ticker.")

    data = df.copy()
    if isinstance(data.columns, pd.MultiIndex):
        data.columns = data.columns.get_level_values(0)

    required = ["Open", "High", "Low", "Close", "Volume"]
    for col in required:
        if col not in data.columns:
            raise ValueError(f"Missing required OHLCV column: {col}")

    data = data[required].sort_index()
    for col in required:
        data[col] = pd.to_numeric(data[col], errors="coerce")

    return data.dropna().astype(float)


def _rsi(close: pd.Series, period: int = 14) -> pd.Series:
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    avg_gain = gain.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    return rsi.where(avg_loss != 0.0, 100.0)


def _build_features(data: pd.DataFrame) -> pd.DataFrame:
    """Engineer 8 OHLCV technical & microstructure features."""
    close = data["Close"]
    high = data["High"]
    low = data["Low"]
    volume = data["Volume"]

    feats = pd.DataFrame(index=data.index)
    feats["ret_5d"] = close.pct_change(5)
    feats["ret_20d"] = close.pct_change(20)
    feats["rsi_14"] = _rsi(close, 14)
    feats["sma_ratio"] = close.rolling(10).mean() / close.rolling(30).mean()

    vol_ma20 = volume.rolling(20).mean().replace(0.0, np.nan)
    feats["vol_surge"] = volume / vol_ma20

    tr = pd.concat(
        [high - low, (high - close.shift(1)).abs(), (low - close.shift(1)).abs()],
        axis=1,
    ).max(axis=1)
    feats["atr_pct"] = tr.rolling(14).mean() / close

    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    macd = ema12 - ema26
    signal = macd.ewm(span=9, adjust=False).mean()
    feats["macd_hist"] = (macd - signal) / close

    bb_mid = close.rolling(20).mean()
    bb_std = close.rolling(20).std().replace(0.0, np.nan)
    feats["bb_pct"] = (close - (bb_mid - 2 * bb_std)) / (4 * bb_std)

    return feats


def run_ml_backtest(
    df: pd.DataFrame,
    capital: float,
    n_estimators: int = 200,
    confidence_threshold: float = 0.52,
    fee_pct: float = 0.05,
    random_state: int = 42,
) -> dict:
    """
    Train a RandomForest on the first 70% of OHLCV rows and simulate
    confidence-filtered trading on the unseen final 30%.
    """
    if capital is None or capital <= 0:
        raise ValueError("Starting capital must be a positive number.")

    data = _prepare_ohlcv(df)
    if len(data) < MIN_ROWS:
        raise ValueError(f"Need at least {MIN_ROWS} trading days; got {len(data)}. Try a longer period.")

    feats = _build_features(data)
    next_close = data["Close"].shift(-1)
    target = (next_close > data["Close"]).astype(int)

    dataset = feats.copy()
    dataset["target"] = target
    dataset["close"] = data["Close"]
    dataset = dataset[next_close.notna()].replace([np.inf, -np.inf], np.nan).dropna()

    if len(dataset) < 60:
        raise ValueError("Insufficient clean rows after indicator warm-up.")

    split = int(len(dataset) * TRAIN_FRACTION)
    train, test = dataset.iloc[:split], dataset.iloc[split:]

    if train["target"].nunique() < 2:
        raise ValueError("Training split has only one target class; try another period.")

    model = RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=6,
        min_samples_leaf=5,
        random_state=random_state,
        n_jobs=-1,
    )
    model.fit(train[FEATURE_COLUMNS].values, train["target"].values)

    probs = model.predict_proba(test[FEATURE_COLUMNS].values)[:, 1]
    accuracy = float(accuracy_score(test["target"].values, (probs >= 0.5).astype(int)))

    readable_names = {
        "ret_5d": "5D Momentum",
        "ret_20d": "20D Momentum",
        "rsi_14": "RSI (14)",
        "sma_ratio": "SMA 10/30 Ratio",
        "vol_surge": "Volume Surge",
        "atr_pct": "Volatility (ATR)",
        "macd_hist": "MACD Histogram",
        "bb_pct": "Bollinger %B",
    }
    importances = sorted(
        [
            {"name": readable_names[col], "weight": round(float(imp) * 100, 1)}
            for col, imp in zip(FEATURE_COLUMNS, model.feature_importances_)
        ],
        key=lambda x: x["weight"],
        reverse=True,
    )

    prices = test["close"].values
    dates = [d.strftime("%Y-%m-%d") for d in test.index]
    fee_rate = fee_pct / 100.0

    cash = float(capital)
    shares = 0.0
    trades = 0
    equity_curve = []
    buy_hold_curve = []

    for i in range(len(prices)):
        price = prices[i]
        if i < len(prices) - 1:
            if probs[i] >= confidence_threshold and shares == 0.0:
                effective_cash = cash * (1.0 - fee_rate)
                shares = effective_cash / price
                cash = 0.0
                trades += 1
            elif probs[i] < (1.0 - confidence_threshold) and shares > 0.0:
                cash = (shares * price) * (1.0 - fee_rate)
                shares = 0.0
                trades += 1

        current_equity = cash + (shares * price)
        equity_curve.append(round(current_equity, 2))
        buy_hold_curve.append(round(capital * (price / prices[0]), 2))

    eq_series = pd.Series(equity_curve)
    rolling_peak = eq_series.cummax()
    drawdowns = (eq_series - rolling_peak) / rolling_peak * 100.0
    max_drawdown = round(float(drawdowns.min()), 2)

    daily_returns = eq_series.pct_change().dropna()
    if len(daily_returns) > 1 and daily_returns.std() > 0:
        sharpe_ratio = round(float((daily_returns.mean() / daily_returns.std()) * np.sqrt(252)), 2)
    else:
        sharpe_ratio = 0.0

    final_value = equity_curve[-1]
    strategy_return = (final_value / capital - 1.0) * 100.0
    buy_hold_return = (prices[-1] / prices[0] - 1.0) * 100.0

    return {
        "final_value": round(float(final_value), 2),
        "strategy_return": round(float(strategy_return), 2),
        "buy_hold_return": round(float(buy_hold_return), 2),
        "trades": int(trades),
        "accuracy": round(accuracy, 4),
        "max_drawdown": max_drawdown,
        "sharpe_ratio": sharpe_ratio,
        "importances": importances,
        "dates": dates,
        "equity_curve": equity_curve,
        "buy_hold_curve": buy_hold_curve,
    }
