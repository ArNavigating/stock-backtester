"""
strategies.py
=============
Lightweight ML backtesting utilities (pandas + numpy + scikit-learn only).

Main entry point:
    run_ml_backtest(df, capital) -> dict
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score

FEATURE_COLUMNS = ["ret_5d", "ret_20d", "rsi_14", "sma_ratio"]
TRAIN_FRACTION = 0.70
SMA_SHORT = 10
SMA_LONG = 30
MIN_ROWS = 100  # need enough history for indicators + a meaningful split


def _prepare_close(df: pd.DataFrame) -> pd.Series:
    """Extract a clean, chronologically sorted Close series from a yfinance frame."""
    if not isinstance(df, pd.DataFrame) or df.empty:
        raise ValueError("df must be a non-empty pandas DataFrame.")

    data = df.copy()

    # Newer yfinance versions return MultiIndex columns, e.g. ("Close", "AAPL").
    if isinstance(data.columns, pd.MultiIndex):
        data.columns = data.columns.get_level_values(0)

    if "Close" not in data.columns:
        raise ValueError("df must contain a 'Close' column (yfinance OHLCV format).")

    data = data.sort_index()
    close = pd.to_numeric(data["Close"], errors="coerce").dropna()
    # Keep a single column even if duplicated column names slipped through.
    if isinstance(close, pd.DataFrame):
        close = close.iloc[:, 0]
    return close.astype(float)


def _rsi(close: pd.Series, period: int = 14) -> pd.Series:
    """Wilder's Relative Strength Index."""
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)

    avg_gain = gain.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()

    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    # No losses in the window -> fully overbought.
    rsi = rsi.where(avg_loss != 0.0, 100.0)
    return rsi


def _build_features(close: pd.Series) -> pd.DataFrame:
    """Engineer technical features using only information available at each close."""
    feats = pd.DataFrame(index=close.index)
    feats["ret_5d"] = close.pct_change(5)
    feats["ret_20d"] = close.pct_change(20)
    feats["rsi_14"] = _rsi(close, 14)
    feats["sma_ratio"] = (
        close.rolling(SMA_SHORT).mean() / close.rolling(SMA_LONG).mean()
    )
    return feats


def run_ml_backtest(
    df: pd.DataFrame,
    capital: float,
    n_estimators: int = 200,
    random_state: int = 42,
) -> dict:
    """
    Train a RandomForest on the first 70% of rows and trade the remaining 30%.

    Parameters
    ----------
    df : pd.DataFrame
        yfinance OHLCV data (must include a 'Close' column).
    capital : float
        Starting cash.
    n_estimators : int
        Number of trees in the forest.
    random_state : int
        Seed for reproducibility.

    Returns
    -------
    dict with:
        final_value     : portfolio value at the end of the test window
        strategy_return : strategy return over the test window, in percent
        buy_hold_return : buy & hold return over the same window, in percent
        trades          : number of executed orders (buys + sells, incl. final liquidation)
        accuracy        : out-of-sample direction accuracy (0-1)

    Trading rules
    -------------
    Signals are computed from data up to and including day t's close and executed
    at day t's close (all-in / all-out, no leverage, no shorting, no fees).
    Predicted 1 -> be fully invested; predicted 0 -> be in cash.
    Any open position is valued (and counted as a closing trade) at the last close.
    """
    if capital is None or capital <= 0:
        raise ValueError("capital must be a positive number.")

    close = _prepare_close(df)
    if len(close) < MIN_ROWS:
        raise ValueError(f"Need at least {MIN_ROWS} valid rows of data; got {len(close)}.")

    feats = _build_features(close)

    # Target: 1 if tomorrow's close > today's close, else 0.
    next_close = close.shift(-1)
    target = (next_close > close).astype(int)

    dataset = feats.copy()
    dataset["target"] = target
    dataset["close"] = close

    # Drop warm-up rows (NaN features) and the final row (no "tomorrow" to label).
    dataset = dataset[next_close.notna()].replace([np.inf, -np.inf], np.nan).dropna()

    if len(dataset) < 50:
        raise ValueError("Not enough usable rows after feature engineering.")

    # Chronological split -- never shuffle time series.
    split = int(len(dataset) * TRAIN_FRACTION)
    train, test = dataset.iloc[:split], dataset.iloc[split:]

    if train["target"].nunique() < 2:
        raise ValueError("Training data contains only one class; cannot fit a classifier.")

    model = RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=6,
        min_samples_leaf=5,
        random_state=random_state,
        n_jobs=-1,
    )
    model.fit(train[FEATURE_COLUMNS].values, train["target"].values)

    preds = model.predict(test[FEATURE_COLUMNS].values)
    accuracy = float(accuracy_score(test["target"].values, preds))

    # ---- Simulate trading on the out-of-sample window ----
    prices = test["close"].values
    cash = float(capital)
    shares = 0.0
    trades = 0

    # The final day has no following session, so act only up to the second-to-last row.
    for i in range(len(prices) - 1):
        price = prices[i]
        if preds[i] == 1 and shares == 0.0:
            shares = cash / price  # buy with all available cash
            cash = 0.0
            trades += 1
        elif preds[i] == 0 and shares > 0.0:
            cash = shares * price  # sell everything, hold cash
            shares = 0.0
            trades += 1

    # Mark to market at the last close (liquidate any open position).
    last_price = prices[-1]
    if shares > 0.0:
        cash = shares * last_price
        shares = 0.0
        trades += 1
    final_value = cash

    strategy_return = (final_value / capital - 1.0) * 100.0
    buy_hold_return = (prices[-1] / prices[0] - 1.0) * 100.0

    return {
        "final_value": round(float(final_value), 2),
        "strategy_return": round(float(strategy_return), 2),
        "buy_hold_return": round(float(buy_hold_return), 2),
        "trades": int(trades),
        "accuracy": round(accuracy, 4),
    }


if __name__ == "__main__":
    # Quick smoke test with synthetic data (no network needed).
    rng = np.random.default_rng(0)
    idx = pd.bdate_range("2018-01-01", periods=1500)
    prices = 100 * np.exp(np.cumsum(rng.normal(0.0004, 0.012, len(idx))))
    demo = pd.DataFrame({"Close": prices}, index=idx)
    print(run_ml_backtest(demo, 10_000))

    # With real data:
    #   import yfinance as yf
    #   df = yf.download("AAPL", period="5y", auto_adjust=True)
    #   print(run_ml_backtest(df, 10_000))
