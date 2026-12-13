"""
strategies.py
=============
Lightweight, fully vectorized quant toolkit (numpy + pandas + scikit-learn only).

Public API
----------
run_quant_forecast(df, capital, ...) -> dict
    1. Out-of-sample ML backtest (chronological 70/30 split).
    2. Stochastic Monte Carlo (GBM) forecast, drift lightly tilted by the ML signal.

run_ml_backtest is kept as a backward-compatible alias.

Conventions
-----------
* All "*_return", "max_drawdown", "prob_profit", "var_95_pct" values are in PERCENT.
* "accuracy" / "gb_accuracy" / "kelly_fraction" are fractions in [0, 1].
* Every value in the returned dict is a native Python type (JSON-serializable).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.metrics import accuracy_score

# --------------------------------------------------------------------------- #
# Constants
# --------------------------------------------------------------------------- #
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
READABLE_NAMES = {
    "ret_5d": "5D Momentum",
    "ret_20d": "20D Momentum",
    "rsi_14": "RSI (14)",
    "sma_ratio": "SMA 10/30 Ratio",
    "vol_surge": "Volume Surge",
    "atr_pct": "Volatility (ATR)",
    "macd_hist": "MACD Histogram",
    "bb_pct": "Bollinger %B",
}

TRAIN_FRACTION = 0.70
MIN_ROWS = 120            # minimum raw trading days
MIN_DATASET_ROWS = 60     # minimum labeled rows after indicator warm-up
MIN_TEST_ROWS = 10

TRADING_DAYS = 252
EWMA_LAMBDA = 0.94        # RiskMetrics decay factor
MU_CAP = 1.0              # clip annualized log drift to +/-100% (sample-mean guard)
ML_TILT_SCALE = 2.0       # tilt = (p_up - 0.5) * sigma * ML_TILT_SCALE  (annualized)
MAX_SIMS = 50_000
MAX_FORECAST_DAYS = 1_260


# --------------------------------------------------------------------------- #
# Data preparation
# --------------------------------------------------------------------------- #
def _flatten_columns(columns: pd.Index) -> pd.Index:
    """Flatten yfinance MultiIndex columns, whichever level holds the OHLCV names."""
    if not isinstance(columns, pd.MultiIndex):
        return columns
    for level in range(columns.nlevels):
        values = columns.get_level_values(level)
        if any(str(v).strip().lower() == "close" for v in values):
            return values
    return columns.get_level_values(0)


def _numeric(series: pd.Series) -> pd.Series:
    """Coerce to float and turn +/-inf into NaN."""
    return pd.to_numeric(series, errors="coerce").astype(float).replace([np.inf, -np.inf], np.nan)


def _prepare_ohlcv(df: pd.DataFrame) -> pd.DataFrame:
    """Clean and standardize a yfinance OHLCV frame (MultiIndex, NaNs, dupes, bad ticks)."""
    if not isinstance(df, pd.DataFrame) or df.empty:
        raise ValueError("No historical market data returned for this ticker.")

    data = df.copy()
    data.columns = [str(c).strip().title() for c in _flatten_columns(data.columns)]
    data = data.loc[:, ~data.columns.duplicated()]  # keep first of any duplicated names

    if "Close" not in data.columns:
        raise ValueError("Missing required OHLCV column: Close")

    close = _numeric(data["Close"])
    out = pd.DataFrame({"Close": close}, index=data.index)
    for col in ("Open", "High", "Low"):
        out[col] = _numeric(data[col]).fillna(close) if col in data.columns else close
    if "Volume" in data.columns:
        out["Volume"] = _numeric(data["Volume"]).fillna(0.0).clip(lower=0.0)
    else:
        out["Volume"] = 0.0

    if not isinstance(out.index, pd.DatetimeIndex):
        try:
            out.index = pd.to_datetime(out.index)
        except (ValueError, TypeError) as exc:
            raise ValueError("DataFrame index must be dates (as returned by yfinance).") from exc

    out = out[out.index.notna()]
    out = out[~out.index.duplicated(keep="last")].sort_index()
    out = out[out["Close"].notna() & (out["Close"] > 0.0)]  # log-returns need positive prices

    # Repair inconsistent bars so that High >= max(Open, Close) and Low <= min(Open, Close).
    out["High"] = out[["High", "Open", "Close"]].max(axis=1)
    out["Low"] = out[["Low", "Open", "Close"]].min(axis=1)

    return out[["Open", "High", "Low", "Close", "Volume"]].astype(float)


# --------------------------------------------------------------------------- #
# Feature engineering (uses only information available at each day's close)
# --------------------------------------------------------------------------- #
def _rsi(close: pd.Series, period: int = 14) -> pd.Series:
    """Wilder's RSI. Flat/rising-only windows (no losses) map to 100."""
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    avg_gain = gain.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.where(avg_loss > 0.0)
    rsi = 100.0 - 100.0 / (1.0 + rs)
    return rsi.where(avg_loss > 0.0, 100.0).where(avg_loss.notna())


def _build_features(data: pd.DataFrame) -> pd.DataFrame:
    """Engineer the 8 technical / microstructure features."""
    close, high, low, volume = data["Close"], data["High"], data["Low"], data["Volume"]

    feats = pd.DataFrame(index=data.index)
    feats["ret_5d"] = close.pct_change(5)
    feats["ret_20d"] = close.pct_change(20)
    feats["rsi_14"] = _rsi(close, 14)
    feats["sma_ratio"] = close.rolling(10).mean() / close.rolling(30).mean()

    # Volume relative to its 20-day average (neutral 1.0 when volume is unavailable).
    vol_ma20 = volume.rolling(20).mean()
    feats["vol_surge"] = (volume / vol_ma20.where(vol_ma20 > 0.0)).fillna(1.0)

    # Average true range as a fraction of price.
    prev_close = close.shift(1)
    true_range = pd.concat(
        [high - low, (high - prev_close).abs(), (low - prev_close).abs()], axis=1
    ).max(axis=1)
    feats["atr_pct"] = true_range.rolling(14).mean() / close

    # MACD histogram (12/26/9), normalized by price.
    macd = close.ewm(span=12, adjust=False).mean() - close.ewm(span=26, adjust=False).mean()
    signal = macd.ewm(span=9, adjust=False).mean()
    feats["macd_hist"] = (macd - signal) / close

    # Bollinger %B (20, 2); neutral 0.5 when the band has zero width.
    bb_mid = close.rolling(20).mean()
    bb_std = close.rolling(20).std()
    width = 4.0 * bb_std
    lower = bb_mid - 2.0 * bb_std
    feats["bb_pct"] = ((close - lower) / width.where(width > 0.0)).fillna(0.5)

    return feats.replace([np.inf, -np.inf], np.nan)


# --------------------------------------------------------------------------- #
# Models
# --------------------------------------------------------------------------- #
def _make_rf(n_estimators: int, random_state: int) -> RandomForestClassifier:
    return RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=6,
        min_samples_leaf=5,
        random_state=random_state,
        n_jobs=-1,
    )


def _make_gb(n_estimators: int, random_state: int) -> HistGradientBoostingClassifier:
    return HistGradientBoostingClassifier(
        max_iter=n_estimators,
        learning_rate=0.05,
        max_depth=3,
        min_samples_leaf=20,
        l2_regularization=1.0,
        early_stopping=False,
        random_state=random_state,
    )


def _prob_up(model, X: np.ndarray) -> np.ndarray:
    """Probability of class 1 (up-move), robust to class ordering."""
    classes = list(model.classes_)
    if 1 not in classes:
        return np.zeros(len(X))
    return model.predict_proba(X)[:, classes.index(1)]


# --------------------------------------------------------------------------- #
# Part 1: out-of-sample ML backtest
# --------------------------------------------------------------------------- #
def _simulate_trading(
    prices: np.ndarray,
    probs: np.ndarray,
    capital: float,
    confidence_threshold: float,
    fee_rate: float,
) -> dict:
    """
    Vectorized, confidence-filtered, long/flat simulation.

    * p >= threshold         -> be fully invested
    * p <  1 - threshold     -> be fully in cash
    * otherwise              -> keep the previous position (hysteresis band)

    Signals are computed from data up to day t's close and executed at that close.
    Every change of position pays `fee_rate` on the traded notional. No trade is
    made on the final bar, and any open position is marked to market (not liquidated).
    """
    n = len(prices)

    signal = np.full(n, np.nan)
    signal[probs >= confidence_threshold] = 1.0
    signal[probs < 1.0 - confidence_threshold] = 0.0
    pos = pd.Series(signal).ffill().fillna(0.0).to_numpy(dtype=float, copy=True)
    pos[-1] = pos[-2]  # nothing to gain from trading on the last bar

    prev_pos = np.concatenate(([0.0], pos[:-1]))
    turnover = np.abs(pos - prev_pos)
    price_ret = np.concatenate(([0.0], prices[1:] / prices[:-1] - 1.0))

    growth = (1.0 + prev_pos * price_ret) * (1.0 - fee_rate * turnover)
    equity = capital * np.cumprod(growth)

    # Risk statistics, anchored on the starting capital.
    curve = np.concatenate(([capital], equity))
    peak = np.maximum.accumulate(curve)
    max_drawdown = float(np.min(curve / peak - 1.0) * 100.0)

    daily = curve[1:] / curve[:-1] - 1.0
    std = float(np.std(daily, ddof=1)) if len(daily) > 1 else 0.0
    sharpe = float(np.mean(daily) / std * np.sqrt(TRADING_DAYS)) if std > 1e-12 else 0.0

    return {
        "equity": equity,
        "trades": int(round(float(turnover.sum()))),
        "max_drawdown": max_drawdown,
        "sharpe": sharpe,
    }


# --------------------------------------------------------------------------- #
# Part 2: Monte Carlo forecast (Geometric Brownian Motion)
# --------------------------------------------------------------------------- #
def _ewma_annual_vol(log_returns: np.ndarray, lam: float = EWMA_LAMBDA) -> float:
    """
    RiskMetrics EWMA volatility, annualized:
        var_t = lam * var_{t-1} + (1 - lam) * r_t^2
    seeded with the mean squared return of the first (up to) 20 observations.
    The last value is the one-step-ahead variance forecast.
    """
    seed = float(np.mean(log_returns[: min(20, len(log_returns))] ** 2))
    squared = np.concatenate(([seed], log_returns**2))
    var = pd.Series(squared).ewm(alpha=1.0 - lam, adjust=False).mean().iloc[-1]
    return float(np.sqrt(max(float(var), 0.0) * TRADING_DAYS))


def _monte_carlo(
    close: pd.Series,
    p_up: float,
    forecast_days: int,
    n_sims: int,
    random_state: int,
) -> dict:
    """
    Simulate GBM paths:  S_{t+dt} = S_t * exp((mu - 0.5*sigma^2)*dt + sigma*sqrt(dt)*Z)

    mu is chosen so that the per-step log drift equals the (ML-tilted) annualized
    mean log return, i.e. mu = mean_log_return * 252 + tilt + 0.5 * sigma^2.
    This avoids double-counting the volatility drag in the (mu - 0.5*sigma^2) term.
    Antithetic variates (Z, -Z) halve the Monte Carlo noise.
    """
    s0 = float(close.iloc[-1])
    log_ret = np.diff(np.log(close.to_numpy(dtype=float)))
    log_ret = log_ret[np.isfinite(log_ret)]

    mu_log = float(np.clip(np.mean(log_ret) * TRADING_DAYS, -MU_CAP, MU_CAP))
    sigma = _ewma_annual_vol(log_ret)
    if not np.isfinite(sigma):
        sigma = 0.0

    # Slight ML tilt: bounded by +/- 0.5 * ML_TILT_SCALE * sigma at p_up in {0, 1}.
    tilt = (p_up - 0.5) * sigma * ML_TILT_SCALE
    mu_log_tilted = mu_log + tilt
    mu = mu_log_tilted + 0.5 * sigma**2  # arithmetic drift used in the GBM formula

    dt = 1.0 / TRADING_DAYS
    rng = np.random.default_rng(random_state)
    half = (n_sims + 1) // 2
    z = rng.standard_normal((half, forecast_days))
    z = np.vstack([z, -z])[:n_sims]

    increments = (mu - 0.5 * sigma**2) * dt + sigma * np.sqrt(dt) * z
    log_paths = np.clip(np.cumsum(increments, axis=1), -50.0, 50.0)  # overflow guard
    paths = s0 * np.exp(log_paths)

    bear, median, bull = np.percentile(paths, [5, 50, 95], axis=0)

    terminal_ret = paths[:, -1] / s0 - 1.0
    prob_profit = float(np.mean(terminal_ret > 0.0) * 100.0)
    var_95_pct = float(max(0.0, -np.percentile(terminal_ret, 5)) * 100.0)

    # Continuous-time Kelly (risk-free rate 0, long-only, no leverage): f* = mu / sigma^2.
    if sigma**2 < 1e-12:
        kelly = 1.0 if mu > 0.0 else 0.0
    else:
        kelly = float(np.clip(mu / sigma**2, 0.0, 1.0))

    last_date = close.index[-1]
    forecast_idx = pd.bdate_range(start=last_date + pd.offsets.BDay(1), periods=forecast_days)

    return {
        "forecast_dates": [d.strftime("%Y-%m-%d") for d in forecast_idx],
        "mc_median": [round(float(x), 2) for x in median],
        "mc_bull_95": [round(float(x), 2) for x in bull],
        "mc_bear_5": [round(float(x), 2) for x in bear],
        "prob_profit": round(prob_profit, 2),
        "var_95_pct": round(var_95_pct, 2),
        "kelly_fraction": round(kelly, 4),
        "mu_annual": round(float(mu), 4),
        "sigma_annual": round(float(sigma), 4),
    }


# --------------------------------------------------------------------------- #
# Orchestrator
# --------------------------------------------------------------------------- #
def run_quant_forecast(
    df: pd.DataFrame,
    capital: float,
    forecast_days: int = 60,
    n_sims: int = 1000,
    n_estimators: int = 200,
    confidence_threshold: float = 0.53,
    fee_pct: float = 0.05,
    random_state: int = 42,
) -> dict:
    """
    Run the out-of-sample ML backtest and the Monte Carlo future forecast.

    Parameters
    ----------
    df : yfinance OHLCV DataFrame (single- or multi-level columns).
    capital : starting cash (> 0).
    forecast_days : future business days to simulate.
    n_sims : number of Monte Carlo paths.
    n_estimators : trees (Random Forest) / boosting iterations (HistGradientBoosting).
    confidence_threshold : in [0.5, 1). Buy when P(up) >= t, go to cash when P(up) < 1 - t.
    fee_pct : transaction fee per trade, in percent of traded notional.
    random_state : seed for models and simulation.

    Returns
    -------
    Backtest keys: final_value, strategy_return, buy_hold_return, sharpe_ratio,
        max_drawdown, trades, accuracy, gb_accuracy, importances, dates,
        equity_curve, buy_hold_curve.
    Forecast keys: forecast_dates, mc_median, mc_bull_95, mc_bear_5, prob_profit,
        var_95_pct, kelly_fraction, plus diagnostics ml_prob_up, mu_annual, sigma_annual.

    Notes
    -----
    * The backtest uses models trained ONLY on the first 70% of labeled rows.
    * The live up-probability that tilts the Monte Carlo drift comes from a Random
      Forest refit on all labeled rows and evaluated on the latest bar's features.
    * buy_hold_return is the gross price return over the test window (no fees).
    """
    # ---- Input validation ----
    try:
        capital = float(capital)
    except (TypeError, ValueError) as exc:
        raise ValueError("Starting capital must be a positive number.") from exc
    if not np.isfinite(capital) or capital <= 0:
        raise ValueError("Starting capital must be a positive number.")
    if not 0.5 <= float(confidence_threshold) < 1.0:
        raise ValueError("confidence_threshold must be in [0.5, 1).")
    if not 0.0 <= float(fee_pct) < 100.0:
        raise ValueError("fee_pct must be in [0, 100).")
    forecast_days, n_sims, n_estimators = int(forecast_days), int(n_sims), int(n_estimators)
    if not 1 <= forecast_days <= MAX_FORECAST_DAYS:
        raise ValueError(f"forecast_days must be between 1 and {MAX_FORECAST_DAYS}.")
    if not 2 <= n_sims <= MAX_SIMS:
        raise ValueError(f"n_sims must be between 2 and {MAX_SIMS}.")
    if n_estimators < 1:
        raise ValueError("n_estimators must be at least 1.")

    # ---- Data & features ----
    data = _prepare_ohlcv(df)
    if len(data) < MIN_ROWS:
        raise ValueError(
            f"Need at least {MIN_ROWS} trading days; got {len(data)}. Try a longer period."
        )

    close = data["Close"]
    feats = _build_features(data)

    # Label: 1 if tomorrow's close > today's close. The final bar has no label.
    next_close = close.shift(-1)
    labeled = next_close.notna()
    dataset = feats.loc[labeled].copy()
    dataset["target"] = (next_close[labeled] > close[labeled]).astype(int)
    dataset["close"] = close[labeled]
    dataset = dataset.dropna()

    if len(dataset) < MIN_DATASET_ROWS:
        raise ValueError("Insufficient clean rows after indicator warm-up.")

    # ---- Chronological 70/30 split (no shuffling) ----
    split = int(len(dataset) * TRAIN_FRACTION)
    train, test = dataset.iloc[:split], dataset.iloc[split:]
    if len(test) < MIN_TEST_ROWS:
        raise ValueError("Out-of-sample window is too short; supply more history.")
    if train["target"].nunique() < 2:
        raise ValueError("Training split has only one target class; try another period.")

    X_train, y_train = train[FEATURE_COLUMNS].to_numpy(), train["target"].to_numpy()
    X_test, y_test = test[FEATURE_COLUMNS].to_numpy(), test["target"].to_numpy()

    rf = _make_rf(n_estimators, random_state).fit(X_train, y_train)
    gb = _make_gb(n_estimators, random_state).fit(X_train, y_train)

    probs = _prob_up(rf, X_test)
    accuracy = float(accuracy_score(y_test, (probs >= 0.5).astype(int)))
    gb_accuracy = float(accuracy_score(y_test, gb.predict(X_test)))

    importances = sorted(
        (
            {"name": READABLE_NAMES[col], "weight": round(float(imp) * 100.0, 1)}
            for col, imp in zip(FEATURE_COLUMNS, rf.feature_importances_)
        ),
        key=lambda item: item["weight"],
        reverse=True,
    )

    # ---- Trading simulation ----
    prices = test["close"].to_numpy(dtype=float)
    sim = _simulate_trading(prices, probs, capital, float(confidence_threshold), fee_pct / 100.0)

    equity = sim["equity"]
    final_value = float(equity[-1])
    strategy_return = (final_value / capital - 1.0) * 100.0
    buy_hold_return = (prices[-1] / prices[0] - 1.0) * 100.0
    buy_hold_curve = capital * prices / prices[0]

    # ---- Live ML signal for the Monte Carlo tilt ----
    p_up = 0.5
    latest = feats.iloc[[-1]][FEATURE_COLUMNS]
    if np.isfinite(latest.to_numpy()).all():
        live_rf = _make_rf(n_estimators, random_state).fit(
            dataset[FEATURE_COLUMNS].to_numpy(), dataset["target"].to_numpy()
        )
        p_up = float(_prob_up(live_rf, latest.to_numpy())[0])

    forecast = _monte_carlo(close, p_up, forecast_days, n_sims, random_state)

    result = {
        "final_value": round(final_value, 2),
        "strategy_return": round(float(strategy_return), 2),
        "buy_hold_return": round(float(buy_hold_return), 2),
        "sharpe_ratio": round(sim["sharpe"], 2),
        "max_drawdown": round(sim["max_drawdown"], 2),
        "trades": int(sim["trades"]),
        "accuracy": round(accuracy, 4),
        "gb_accuracy": round(gb_accuracy, 4),
        "importances": importances,
        "dates": [d.strftime("%Y-%m-%d") for d in test.index],
        "equity_curve": [round(float(x), 2) for x in equity],
        "buy_hold_curve": [round(float(x), 2) for x in buy_hold_curve],
        "ml_prob_up": round(p_up, 4),
    }
    result.update(forecast)
    return result


# Backward-compatible alias.
run_ml_backtest = run_quant_forecast