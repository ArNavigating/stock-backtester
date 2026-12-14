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



# =========================================================================== #
# NEW CONSTANTS  (paste next to your existing constants)
# =========================================================================== #
STRATEGIES = ("rf", "ensemble", "sma_cross", "rsi_reversion")
STRATEGY_LABELS = {
    "rf": "Random Forest",
    "ensemble": "Ensemble (RF + GB)",
    "sma_cross": "SMA Cross (10/30)",
    "rsi_reversion": "RSI Mean Reversion",
}
RSI_BUY, RSI_SELL = 35.0, 65.0
BB_BUY, BB_SELL = 0.15, 0.85
PROFIT_FACTOR_CAP = 99.9
AUDIT_ALPHA = 0.05


# =========================================================================== #
# NEW / UPDATED FUNCTIONS  (replace your old _simulate_trading, _monte_carlo,
# run_quant_forecast; add _generate_signals and _permutation_audit)
# =========================================================================== #
def _ffill_positions(signal: np.ndarray) -> np.ndarray:
    """Forward-fill a {1, 0, NaN} signal; positions before the first signal are cash (0)."""
    return pd.Series(signal).ffill().fillna(0.0).to_numpy(dtype=float, copy=True)


def _hysteresis_positions(prob: np.ndarray, threshold: float) -> np.ndarray:
    """p >= t -> 1 (long), p < 1 - t -> 0 (cash), otherwise hold the previous position."""
    signal = np.full(len(prob), np.nan)
    signal[prob >= threshold] = 1.0
    signal[prob < 1.0 - threshold] = 0.0
    return _ffill_positions(signal)


def _generate_signals(
    strategy: str,
    train: pd.DataFrame,
    test: pd.DataFrame,
    n_estimators: int,
    confidence_threshold: float,
    random_state: int,
    cache: dict | None = None,
):
    """
    Build the long/flat position array for the test window.

    strategy:
        "rf"            RandomForest P(up) with confidence hysteresis.
        "ensemble"      0.5 * P_rf + 0.5 * P_gb soft vote with confidence hysteresis.
        "sma_cross"     long when sma_ratio > 1, else cash.
        "rsi_reversion" long when rsi_14 < 35 or bb_pct < 0.15; cash when rsi_14 > 65
                        or bb_pct > 0.85; otherwise hold the previous position.

    `cache` (optional dict) lets repeated calls reuse the fitted models, so scoring
    all four strategies fits each model only once.

    Returns (pos_array, rf_model, rf_acc, gb_acc). Accuracies are out-of-sample
    direction accuracies at a 0.5 cutoff, regardless of the chosen strategy.
    """
    strategy = str(strategy).strip().lower()
    if strategy not in STRATEGIES:
        raise ValueError(f"strategy must be one of {list(STRATEGIES)}.")
    cache = {} if cache is None else cache

    X_test = test[FEATURE_COLUMNS].to_numpy()
    if "rf" not in cache:
        X_train = train[FEATURE_COLUMNS].to_numpy()
        y_train = train["target"].to_numpy()
        y_test = test["target"].to_numpy()
        rf = _make_rf(n_estimators, random_state).fit(X_train, y_train)
        gb = _make_gb(n_estimators, random_state).fit(X_train, y_train)
        p_rf, p_gb = _prob_up(rf, X_test), _prob_up(gb, X_test)
        cache.update(
            rf=rf,
            p_rf=p_rf,
            p_gb=p_gb,
            rf_acc=float(accuracy_score(y_test, (p_rf >= 0.5).astype(int))),
            gb_acc=float(accuracy_score(y_test, (p_gb >= 0.5).astype(int))),
        )

    if strategy == "rf":
        pos = _hysteresis_positions(cache["p_rf"], confidence_threshold)
    elif strategy == "ensemble":
        blend = 0.5 * cache["p_rf"] + 0.5 * cache["p_gb"]
        pos = _hysteresis_positions(blend, confidence_threshold)
    elif strategy == "sma_cross":
        pos = np.where(test["sma_ratio"].to_numpy() > 1.0, 1.0, 0.0)
    else:  # rsi_reversion
        rsi = test["rsi_14"].to_numpy()
        bb = test["bb_pct"].to_numpy()
        signal = np.full(len(test), np.nan)
        signal[(rsi < RSI_BUY) | (bb < BB_BUY)] = 1.0
        signal[(rsi > RSI_SELL) | (bb > BB_SELL)] = 0.0  # exit wins any conflict
        pos = _ffill_positions(signal)

    return pos, cache["rf"], cache["rf_acc"], cache["gb_acc"]


def _simulate_trading(
    prices: np.ndarray,
    pos: np.ndarray,
    dates: list,
    capital: float,
    fee_rate: float,
) -> dict:
    """
    Vectorized long/flat simulation of a position array (decided and executed at each close).

    Equity compounds `(1 + held_pos * price_ret) * (1 - fee_rate * |trade|)` per bar.
    No trade is made on the final bar; an open position is marked to market.

    Round-trip P&L is exactly equity-after-exit minus equity-before-entry, so it is net
    of both fees. win_rate / profit_factor use CLOSED round trips only (the open trade, if
    any, appears in trade_log with status "OPEN").
    """
    prices = np.asarray(prices, dtype=float)
    n = len(prices)
    pos = (np.asarray(pos, dtype=float) > 0.5).astype(float)
    if n >= 2:
        pos[-1] = pos[-2]

    prev_pos = np.concatenate(([0.0], pos[:-1]))
    turnover = np.abs(pos - prev_pos)
    price_ret = np.concatenate(([0.0], prices[1:] / prices[:-1] - 1.0))

    gross_growth = 1.0 + prev_pos * price_ret
    equity = capital * np.cumprod(gross_growth * (1.0 - fee_rate * turnover))
    gross_equity = capital * np.cumprod(gross_growth)

    strategy_return = float((equity[-1] / capital - 1.0) * 100.0)
    gross_return = float((gross_equity[-1] / capital - 1.0) * 100.0)

    # Risk statistics, anchored on the starting capital.
    curve = np.concatenate(([capital], equity))
    peak = np.maximum.accumulate(curve)
    max_drawdown = float(np.min(curve / peak - 1.0) * 100.0)
    daily = curve[1:] / curve[:-1] - 1.0
    std = float(np.std(daily, ddof=1)) if len(daily) > 1 else 0.0
    sharpe = float(np.mean(daily) / std * np.sqrt(TRADING_DAYS)) if std > 1e-12 else 0.0

    # ---- Trades ----
    date_str = [str(d) for d in dates]
    entries = np.flatnonzero((pos > 0.5) & (prev_pos < 0.5))
    exits = np.flatnonzero((pos < 0.5) & (prev_pos > 0.5))

    markers = [
        {
            "idx": int(i),
            "date": date_str[i],
            "side": side,
            "price": round(float(prices[i]), 2),
            "equity": round(float(equity[i]), 2),
        }
        for side, arr in (("BUY", entries), ("SELL", exits))
        for i in arr
    ]
    markers.sort(key=lambda m: m["idx"])

    trade_log: list = []
    win_rate, profit_factor = 0.0, 0.0
    k = len(entries)
    if k:
        exit_idx = np.concatenate((exits, [n - 1]))[:k].astype(int)  # open trade ends at last bar
        is_open = np.arange(k) >= len(exits)
        eq_in, eq_out = curve[entries], curve[exit_idx + 1]  # curve[i] = equity before bar i
        pnl_abs = eq_out - eq_in
        pnl_pct = pnl_abs / eq_in * 100.0
        try:
            ts = pd.to_datetime(pd.Index(date_str))
            held_days = [int(d) for d in (ts[exit_idx] - ts[entries]).days]
        except (ValueError, TypeError):
            held_days = [int(d) for d in (exit_idx - entries)]

        for j in range(k - 1, -1, -1):  # newest first
            trade_log.append(
                {
                    "entry_date": date_str[entries[j]],
                    "exit_date": date_str[exit_idx[j]],
                    "days": held_days[j],
                    "entry_price": round(float(prices[entries[j]]), 2),
                    "exit_price": round(float(prices[exit_idx[j]]), 2),
                    "pnl_pct": round(float(pnl_pct[j]), 2),
                    "pnl_abs": round(float(pnl_abs[j]), 2),
                    "status": "OPEN" if is_open[j] else "CLOSED",
                }
            )

        closed = pnl_abs[~is_open]
        if len(closed):
            win_rate = float(np.mean(closed > 0.0) * 100.0)
            gross_wins = float(closed[closed > 0.0].sum())
            gross_losses = float(-closed[closed < 0.0].sum())
            if gross_losses > 1e-12:
                profit_factor = min(gross_wins / gross_losses, PROFIT_FACTOR_CAP)
            elif gross_wins > 0.0:
                profit_factor = PROFIT_FACTOR_CAP

    return {
        "equity": equity,
        "pos": pos,
        "price_ret": price_ret,
        "trades": int(len(entries) + len(exits)),
        "max_drawdown": max_drawdown,
        "sharpe": sharpe,
        "strategy_return": strategy_return,
        "gross_return": gross_return,
        "fee_drag_pct": gross_return - strategy_return,
        "win_rate": win_rate,
        "profit_factor": float(profit_factor),
        "trade_markers": markers,
        "trade_log": trade_log,
    }


def _permutation_audit(
    price_ret: np.ndarray,
    pos: np.ndarray,
    actual_sharpe: float,
    random_state: int,
    n_perms: int = 300,
    fee_rate: float = 0.0,
) -> dict:
    """
    Circular-shift permutation test ("was it luck?").

    The position array is rotated by random offsets (keeping its time-in-market,
    holding periods and turnover intact) while prices stay put, which destroys any
    genuine timing skill. Each shifted strategy is scored with the same net-of-fee
    Sharpe formula. One-sided p-value (Phipson-Smyth, add-one):
        p = (1 + #{null Sharpe >= actual}) / (1 + n_null)
    Offsets within 5% of the sample length of zero are excluded, because positions are
    autocorrelated and tiny shifts would nearly replicate the real strategy.
    If fewer distinct offsets exist than `n_perms`, all of them are used (exact test).
    """
    price_ret = np.asarray(price_ret, dtype=float)
    pos = (np.asarray(pos, dtype=float) > 0.5).astype(float)
    n = len(pos)
    n_perms = max(int(n_perms), 1)

    if n < 10 or float(np.ptp(pos)) == 0.0:
        return {
            "p_value": 1.0,
            "defeated_luck": False,
            "audit_verdict": (
                "The strategy never changed position in the test window, so there is no "
                "timing decision to audit. Its result simply mirrors the market while invested."
            ),
            "n_perms": 0,
            "null_sharpe_95": 0.0,
        }

    lo = max(1, int(0.05 * n))
    hi = n - lo
    if hi < lo:
        lo, hi = 1, n - 1
    candidates = np.arange(lo, hi + 1)
    rng = np.random.default_rng(random_state)
    offsets = (
        rng.choice(candidates, size=n_perms, replace=False)
        if len(candidates) > n_perms
        else candidates
    )

    idx = (np.arange(n)[None, :] - offsets[:, None]) % n
    shifted = pos[idx]                              # (n_perms, n) rotated decisions
    held = np.roll(shifted, 1, axis=1)              # position carried into each bar
    turn = np.abs(shifted - held)
    daily = (1.0 + held * price_ret[None, :]) * (1.0 - fee_rate * turn) - 1.0

    mean = daily.mean(axis=1)
    std = daily.std(axis=1, ddof=1)
    safe_std = np.where(std > 1e-12, std, 1.0)
    null = np.where(std > 1e-12, mean / safe_std * np.sqrt(TRADING_DAYS), 0.0)

    m = len(null)
    beat = int(np.sum(null >= actual_sharpe - 1e-9))
    p_value = (1.0 + beat) / (1.0 + m)
    defeated = bool(p_value < AUDIT_ALPHA)

    if p_value < 0.01:
        verdict = (
            f"Strong evidence of skill: only {beat} of {m} randomly re-timed versions of this "
            f"strategy matched its Sharpe ratio (p = {p_value:.3f}). The edge is very unlikely to be luck."
        )
    elif defeated:
        verdict = (
            f"Moderate evidence of skill: {beat} of {m} randomly re-timed versions matched its "
            f"Sharpe ratio (p = {p_value:.3f}). Promising, but confirm on more data."
        )
    elif p_value < 0.20:
        verdict = (
            f"Inconclusive: {beat} of {m} random re-timings did as well (p = {p_value:.3f}). "
            f"The result could plausibly be luck."
        )
    else:
        verdict = (
            f"No evidence of skill: {beat} of {m} random re-timings did as well or better "
            f"(p = {p_value:.3f}). This performance looks like luck or simple market exposure."
        )
    if defeated and actual_sharpe <= 0.0:
        verdict += " Note: it still lost money in absolute terms; it merely beat random timing."

    return {
        "p_value": round(float(p_value), 4),
        "defeated_luck": defeated,
        "audit_verdict": verdict,
        "n_perms": int(m),
        "null_sharpe_95": round(float(np.percentile(null, 95)), 2),
    }


def _monte_carlo(
    close: pd.Series,
    p_up: float,
    forecast_days: int,
    n_sims: int,
    random_state: int,
    capital: float,
) -> dict:
    """
    Simulate GBM paths:  S_{t+dt} = S_t * exp((mu - 0.5*sigma^2)*dt + sigma*sqrt(dt)*Z)

    mu is set so the per-step log drift equals the (ML-tilted) annualized mean log return:
    mu = mean_log_return * 252 + tilt + 0.5 * sigma^2. Antithetic variates (Z, -Z) are used.

    Risk outputs (horizon = forecast_days, measured on terminal return):
        var_95_pct / cvar_95_pct   loss at the 5th percentile / mean loss beyond it (percent)
        var_95_amount / cvar_95_amount   the same applied to `capital`
        full_kelly_pct   continuous Kelly mu / sigma^2, clipped to [0, 100] (no leverage/shorting)
        half_kelly_pct   half of that; recommended_capital / recommended_shares size a position on it
    """
    s0 = float(close.iloc[-1])
    log_ret = np.diff(np.log(close.to_numpy(dtype=float)))
    log_ret = log_ret[np.isfinite(log_ret)]

    mu_log = float(np.clip(np.mean(log_ret) * TRADING_DAYS, -MU_CAP, MU_CAP))
    sigma = _ewma_annual_vol(log_ret)
    if not np.isfinite(sigma):
        sigma = 0.0

    tilt = (p_up - 0.5) * sigma * ML_TILT_SCALE
    mu = mu_log + tilt + 0.5 * sigma**2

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
    q05 = float(np.percentile(terminal_ret, 5))
    tail = terminal_ret[terminal_ret <= q05]  # never empty: the minimum is always <= q05
    var_pct = max(0.0, -q05) * 100.0
    cvar_pct = max(0.0, -float(tail.mean())) * 100.0

    if sigma**2 < 1e-12:
        kelly = 1.0 if mu > 0.0 else 0.0
    else:
        kelly = float(np.clip(mu / sigma**2, 0.0, 1.0))
    half_kelly = kelly / 2.0
    recommended_capital = capital * half_kelly

    forecast_idx = pd.bdate_range(
        start=close.index[-1] + pd.offsets.BDay(1), periods=forecast_days
    )

    return {
        "forecast_dates": [d.strftime("%Y-%m-%d") for d in forecast_idx],
        "mc_median": [round(float(x), 2) for x in median],
        "mc_bull_95": [round(float(x), 2) for x in bull],
        "mc_bear_5": [round(float(x), 2) for x in bear],
        "prob_profit": round(prob_profit, 2),
        "var_95_pct": round(var_pct, 2),
        "cvar_95_pct": round(cvar_pct, 2),
        "var_95_amount": round(float(capital * var_pct / 100.0), 2),
        "cvar_95_amount": round(float(capital * cvar_pct / 100.0), 2),
        "kelly_fraction": round(kelly, 4),
        "full_kelly_pct": round(kelly * 100.0, 2),
        "half_kelly_pct": round(half_kelly * 100.0, 2),
        "recommended_capital": round(float(recommended_capital), 2),
        "recommended_shares": int(recommended_capital // s0),
        "mu_annual": round(float(mu), 4),
        "sigma_annual": round(float(sigma), 4),
    }


def run_quant_forecast(
    df: pd.DataFrame,
    capital: float,
    forecast_days: int = 60,
    n_sims: int = 1000,
    n_estimators: int = 200,
    confidence_threshold: float = 0.53,
    fee_pct: float = 0.05,
    random_state: int = 42,
    strategy: str = "rf",
) -> dict:
    """
    Out-of-sample strategy backtest (chronological 70/30 split) + Monte Carlo forecast.

    strategy: "rf" | "ensemble" | "sma_cross" | "rsi_reversion".

    Backtest keys: final_value, strategy_return, gross_return, fee_drag_pct,
        buy_hold_return, sharpe_ratio, max_drawdown, trades, win_rate, profit_factor,
        accuracy, gb_accuracy, importances, dates, equity_curve, buy_hold_curve,
        trade_markers, trade_log, strategy, strategy_label, strategy_comparison.
    Audit keys: p_value, defeated_luck, audit_verdict, n_perms, null_sharpe_95.
    Forecast keys: forecast_dates, mc_median, mc_bull_95, mc_bear_5, prob_profit,
        var_95_pct, cvar_95_pct, var_95_amount, cvar_95_amount, kelly_fraction,
        full_kelly_pct, half_kelly_pct, recommended_capital, recommended_shares,
        ml_prob_up, mu_annual, sigma_annual.

    Percent-valued fields are in percent; accuracy, gb_accuracy and kelly_fraction are fractions.
    Note: accuracy/gb_accuracy/importances always describe the ML models, whichever strategy is
    selected. All returned values are native Python types.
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
    strategy = str(strategy).strip().lower()
    if strategy not in STRATEGIES:
        raise ValueError(f"strategy must be one of {list(STRATEGIES)}.")

    # ---- Data & features ----
    data = _prepare_ohlcv(df)
    if len(data) < MIN_ROWS:
        raise ValueError(
            f"Need at least {MIN_ROWS} trading days; got {len(data)}. Try a longer period."
        )

    close = data["Close"]
    feats = _build_features(data)

    next_close = close.shift(-1)  # label: 1 if tomorrow's close > today's; last bar unlabeled
    labeled = next_close.notna()
    dataset = feats.loc[labeled].copy()
    dataset["target"] = (next_close[labeled] > close[labeled]).astype(int)
    dataset["close"] = close[labeled]
    dataset = dataset.dropna()

    if len(dataset) < MIN_DATASET_ROWS:
        raise ValueError("Insufficient clean rows after indicator warm-up.")

    split = int(len(dataset) * TRAIN_FRACTION)  # chronological split, never shuffled
    train, test = dataset.iloc[:split], dataset.iloc[split:]
    if len(test) < MIN_TEST_ROWS:
        raise ValueError("Out-of-sample window is too short; supply more history.")
    if train["target"].nunique() < 2:
        raise ValueError("Training split has only one target class; try another period.")

    prices = test["close"].to_numpy(dtype=float)
    dates = [d.strftime("%Y-%m-%d") for d in test.index]
    fee_rate = float(fee_pct) / 100.0
    threshold = float(confidence_threshold)

    # ---- Signals, simulation and audit for the selected strategy ----
    cache: dict = {}
    pos, rf, rf_acc, gb_acc = _generate_signals(
        strategy, train, test, n_estimators, threshold, random_state, cache
    )
    sim = _simulate_trading(prices, pos, dates, capital, fee_rate)
    audit = _permutation_audit(
        sim["price_ret"], sim["pos"], sim["sharpe"], random_state, fee_rate=fee_rate
    )

    importances = sorted(
        (
            {"name": READABLE_NAMES[col], "weight": round(float(imp) * 100.0, 1)}
            for col, imp in zip(FEATURE_COLUMNS, rf.feature_importances_)
        ),
        key=lambda item: item["weight"],
        reverse=True,
    )

    # ---- Head-to-head comparison on the identical test split ----
    def _row(key: str, name: str, s: dict, selected: bool) -> dict:
        return {
            "key": key,
            "name": name,
            "return_pct": round(float(s["strategy_return"]), 2),
            "sharpe": round(float(s["sharpe"]), 2),
            "max_drawdown": round(float(s["max_drawdown"]), 2),
            "trades": int(s["trades"]),
            "selected": bool(selected),
        }

    comparison = []
    for key in STRATEGIES:
        if key == strategy:
            s = sim
        else:
            pos_k, _, _, _ = _generate_signals(
                key, train, test, n_estimators, threshold, random_state, cache
            )
            s = _simulate_trading(prices, pos_k, dates, capital, fee_rate)
        comparison.append(_row(key, STRATEGY_LABELS[key], s, key == strategy))
    buy_hold = _simulate_trading(prices, np.ones(len(prices)), dates, capital, 0.0)
    comparison.append(_row("buy_hold", "Buy & Hold", buy_hold, False))

    # ---- Live ML signal (RF refit on all labeled rows) to tilt the Monte Carlo drift ----
    p_up = 0.5
    latest = feats.iloc[[-1]][FEATURE_COLUMNS]
    if np.isfinite(latest.to_numpy()).all():
        live_rf = _make_rf(n_estimators, random_state).fit(
            dataset[FEATURE_COLUMNS].to_numpy(), dataset["target"].to_numpy()
        )
        p_up = float(_prob_up(live_rf, latest.to_numpy())[0])

    forecast = _monte_carlo(close, p_up, forecast_days, n_sims, random_state, capital)

    equity = sim["equity"]
    result = {
        "strategy": strategy,
        "strategy_label": STRATEGY_LABELS[strategy],
        "final_value": round(float(equity[-1]), 2),
        "strategy_return": round(sim["strategy_return"], 2),
        "gross_return": round(sim["gross_return"], 2),
        "fee_drag_pct": round(sim["fee_drag_pct"], 2),
        "buy_hold_return": round(float((prices[-1] / prices[0] - 1.0) * 100.0), 2),
        "sharpe_ratio": round(sim["sharpe"], 2),
        "max_drawdown": round(sim["max_drawdown"], 2),
        "trades": int(sim["trades"]),
        "win_rate": round(sim["win_rate"], 2),
        "profit_factor": round(sim["profit_factor"], 2),
        "accuracy": round(rf_acc, 4),
        "gb_accuracy": round(gb_acc, 4),
        "importances": importances,
        "dates": dates,
        "equity_curve": [round(float(x), 2) for x in equity],
        "buy_hold_curve": [round(float(x), 2) for x in capital * prices / prices[0]],
        "trade_markers": sim["trade_markers"],
        "trade_log": sim["trade_log"],
        "strategy_comparison": comparison,
        "ml_prob_up": round(p_up, 4),
    }
    result.update(audit)
    result.update(forecast)
    return result

def run_portfolio_lab(
    close_df: pd.DataFrame,
    capital: float,
    forecast_days: int = 60,
    n_sims: int = 2000,
    random_state: int = 42,
) -> dict:
    """
    Multi-asset portfolio risk & diversification engine (pure numpy/pandas).
    Computes correlation matrix, Diversification Ratio, analytical Minimum-Variance
    weights (long-only clipped), and correlated multivariate GBM 95% VaR / CVaR.
    """
    if close_df is None or close_df.empty or close_df.shape[1] < 2:
        raise ValueError("Enter at least 2 valid tickers separated by commas (e.g., RELIANCE.NS, TCS.NS, NVDA).")

    clean = close_df.dropna(how="all").ffill().dropna()
    if len(clean) < 60:
        raise ValueError("Need at least 60 overlapping trading days across all selected tickers.")

    tickers = [str(c) for c in clean.columns]
    n_assets = len(tickers)
    prices = clean.to_numpy(dtype=float)
    log_ret = np.diff(np.log(prices), axis=0)

    # Annualized covariance & correlation matrices
    cov_annual = np.cov(log_ret, rowvar=False) * TRADING_DAYS
    corr_matrix = np.corrcoef(log_ret, rowvar=False)
    vols = np.sqrt(np.clip(np.diag(cov_annual), 1e-12, None))

    # Equal-weight baseline vs. analytical long-only Minimum-Variance weights
    w_eq = np.full(n_assets, 1.0 / n_assets)
    inv_cov = np.linalg.pinv(cov_annual + np.eye(n_assets) * 1e-6)
    raw_min_var = inv_cov @ np.ones(n_assets)
    w_mv = np.clip(raw_min_var, 0.0, None)
    w_mv = w_mv / w_mv.sum() if w_mv.sum() > 0 else w_eq

    port_vol_eq = float(np.sqrt(w_eq @ cov_annual @ w_eq))
    port_vol_mv = float(np.sqrt(w_mv @ cov_annual @ w_mv))
    weighted_avg_vol = float(w_eq @ vols)
    div_ratio = round(weighted_avg_vol / max(port_vol_eq, 1e-12), 2)

    # Correlated Cholesky Monte Carlo simulation for equal-weight portfolio
    mu_vec = np.clip(np.mean(log_ret, axis=0) * TRADING_DAYS, -MU_CAP, MU_CAP)
    dt = 1.0 / TRADING_DAYS
    chol = np.linalg.cholesky(cov_annual + np.eye(n_assets) * 1e-8)

    rng = np.random.default_rng(random_state)
    z = rng.standard_normal((n_sims, forecast_days, n_assets))
    corr_shocks = z @ chol.T * np.sqrt(dt)
    drift = (mu_vec - 0.5 * vols**2) * dt
    asset_paths = np.exp(np.cumsum(drift + corr_shocks, axis=1))
    port_terminal = asset_paths[:, -1, :] @ w_eq - 1.0

    q05 = float(np.percentile(port_terminal, 5))
    tail = port_terminal[port_terminal <= q05]
    var_95_pct = max(0.0, -q05) * 100.0
    cvar_95_pct = max(0.0, -float(tail.mean())) * 100.0

    return {
        "tickers": tickers,
        "corr_matrix": [[round(float(val), 2) for val in row] for row in corr_matrix],
        "equal_vol_pct": round(port_vol_eq * 100.0, 2),
        "min_var_vol_pct": round(port_vol_mv * 100.0, 2),
        "diversification_ratio": div_ratio,
        "weights_table": [
            {
                "ticker": tickers[i],
                "vol_pct": round(float(vols[i]) * 100.0, 2),
                "eq_weight_pct": round(float(w_eq[i]) * 100.0, 1),
                "mv_weight_pct": round(float(w_mv[i]) * 100.0, 1),
            }
            for i in range(n_assets)
        ],
        "var_95_pct": round(var_95_pct, 2),
        "cvar_95_pct": round(cvar_95_pct, 2),
        "var_95_amount": round(float(capital * var_95_pct / 100.0), 2),
        "cvar_95_amount": round(float(capital * cvar_95_pct / 100.0), 2),
        "prob_profit": round(float(np.mean(port_terminal > 0.0) * 100.0), 2),
    }

# Backward-compatible alias.
run_ml_backtest = run_quant_forecast