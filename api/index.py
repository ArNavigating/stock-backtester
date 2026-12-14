import os
import sys
import traceback
from flask import Flask, jsonify, render_template, request
import yfinance as yf
import pandas as pd

try:
    yf.set_tz_cache_location("/tmp")
except Exception:
    pass

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(CURRENT_DIR)
if CURRENT_DIR not in sys.path:
    sys.path.insert(0, CURRENT_DIR)

from strategies import run_portfolio_lab, run_quant_forecast

app = Flask(
    __name__,
    template_folder=os.path.join(ROOT_DIR, "templates"),
    static_folder=os.path.join(ROOT_DIR, "static"),
)

INDIAN_INDICES = {"^NSEI", "^BSESN", "^NSEBANK", "^CNXIT", "^NSMIDCP"}

@app.route("/", methods=["GET", "POST"])
def home():
    results = None
    error = None

    form_data = {
        "ticker": "RELIANCE.NS",
        "strategy": "rf",
        "period": "2y",
        "capital": 100000,
        "n_estimators": 200,
        "confidence": 53,
        "fee_pct": 0.05,
        "forecast_days": 60,
        "n_sims": 1000,
    }

    if request.method == "POST":
        form_data["ticker"] = request.form.get("ticker", "RELIANCE.NS").strip().upper()
        form_data["strategy"] = request.form.get("strategy", "rf").strip().lower()
        form_data["period"] = request.form.get("period", "2y")
        form_data["capital"] = float(request.form.get("capital", 100000))
        form_data["n_estimators"] = int(request.form.get("n_estimators", 200))
        form_data["confidence"] = float(request.form.get("confidence", 53))
        form_data["fee_pct"] = float(request.form.get("fee_pct", 0.05))
        form_data["forecast_days"] = int(request.form.get("forecast_days", 60))
        form_data["n_sims"] = int(request.form.get("n_sims", 1000))

        try:
            df = yf.download(
                form_data["ticker"],
                period=form_data["period"],
                auto_adjust=True,
                progress=False,
            )

            if df is None or df.empty:
                error = f"TICKER NOT FOUND: '{form_data['ticker']}'. TRY RELIANCE.NS, NVDA, OR ^NSEI."
            else:
                raw = run_quant_forecast(
                    df=df,
                    capital=form_data["capital"],
                    forecast_days=form_data["forecast_days"],
                    n_sims=form_data["n_sims"],
                    n_estimators=form_data["n_estimators"],
                    confidence_threshold=form_data["confidence"] / 100.0,
                    fee_pct=form_data["fee_pct"],
                    strategy=form_data["strategy"],
                )

                is_inr = form_data["ticker"].endswith((".NS", ".BO")) or form_data["ticker"] in INDIAN_INDICES
                currency = "₹" if is_inr else "$"

                buy_hold_value = form_data["capital"] * (1.0 + raw["buy_hold_return"] / 100.0)
                alpha = round(raw["strategy_return"] - raw["buy_hold_return"], 2)

                close_col = df["Close"].iloc[-1]
                last_price = float(close_col.item() if hasattr(close_col, "item") else close_col)

                results = {
                    "ticker": form_data["ticker"],
                    "strategy": raw["strategy"],
                    "strategy_label": raw["strategy_label"],
                    "period": form_data["period"].upper(),
                    "currency": currency,
                    "last_price": f"{last_price:,.2f}",
                    "initial_capital": f"{form_data['capital']:,.2f}",
                    "final_value": f"{raw['final_value']:,.2f}",
                    "strategy_return": raw["strategy_return"],
                    "gross_return": raw["gross_return"],
                    "fee_drag_pct": raw["fee_drag_pct"],
                    "buy_hold_value": f"{buy_hold_value:,.2f}",
                    "buy_hold_return": raw["buy_hold_return"],
                    "alpha": alpha,
                    "trades": raw["trades"],
                    "win_rate": raw["win_rate"],
                    "profit_factor": raw["profit_factor"],
                    "accuracy_pct": round(raw["accuracy"] * 100, 1),
                    "gb_accuracy_pct": round(raw["gb_accuracy"] * 100, 1),
                    "max_drawdown": raw["max_drawdown"],
                    "sharpe_ratio": raw["sharpe_ratio"],
                    "importances": raw["importances"],
                    "dates": raw["dates"],
                    "equity_curve": raw["equity_curve"],
                    "buy_hold_curve": raw["buy_hold_curve"],
                    "trade_markers": raw["trade_markers"],
                    "trade_log": raw["trade_log"],
                    "strategy_comparison": raw["strategy_comparison"],
                    "beat_market": raw["strategy_return"] > raw["buy_hold_return"],
                    # Statistical Luck / Overfitting Audit
                    "p_value": raw["p_value"],
                    "defeated_luck": raw["defeated_luck"],
                    "audit_verdict": raw["audit_verdict"],
                    "n_perms": raw["n_perms"],
                    "null_sharpe_95": raw["null_sharpe_95"],
                    # Monte Carlo & Actionable Risk Sizing
                    "forecast_days": form_data["forecast_days"],
                    "n_sims": form_data["n_sims"],
                    "forecast_dates": raw["forecast_dates"],
                    "mc_median": raw["mc_median"],
                    "mc_bull_95": raw["mc_bull_95"],
                    "mc_bear_5": raw["mc_bear_5"],
                    "mc_median_end": f"{raw['mc_median'][-1]:,.2f}",
                    "mc_bull_end": f"{raw['mc_bull_95'][-1]:,.2f}",
                    "mc_bear_end": f"{raw['mc_bear_5'][-1]:,.2f}",
                    "prob_profit": raw["prob_profit"],
                    "var_95_pct": raw["var_95_pct"],
                    "cvar_95_pct": raw["cvar_95_pct"],
                    "var_95_amount": f"{raw['var_95_amount']:,.2f}",
                    "cvar_95_amount": f"{raw['cvar_95_amount']:,.2f}",
                    "full_kelly_pct": raw["full_kelly_pct"],
                    "half_kelly_pct": raw["half_kelly_pct"],
                    "recommended_capital": f"{raw['recommended_capital']:,.2f}",
                    "recommended_shares": raw["recommended_shares"],
                    "ml_prob_up_pct": round(raw["ml_prob_up"] * 100, 1),
                    "mu_annual_pct": round(raw["mu_annual"] * 100, 1),
                    "sigma_annual_pct": round(raw["sigma_annual"] * 100, 1),
                }

        except ValueError as ve:
            error = str(ve)
        except Exception as e:
            traceback.print_exc()
            error = f"EXECUTION ERROR: {str(e)}"

    return render_template("index.html", results=results, error=error, form=form_data)

@app.route("/api/portfolio", methods=["POST"])
def api_portfolio():
    try:
        payload = request.get_json(silent=True) or {}
        raw_tickers = str(payload.get("tickers", "RELIANCE.NS, TCS.NS, HDFCBANK.NS, NVDA"))
        tickers = [t.strip().upper() for t in raw_tickers.split(",") if t.strip()][:6]
        if len(tickers) < 2:
            return jsonify({"error": "Enter at least 2 comma-separated tickers (max 6)."}), 400

        period = str(payload.get("period", "2y"))
        capital = float(payload.get("capital", 100000))
        forecast_days = int(payload.get("forecast_days", 60))

        df = yf.download(tickers, period=period, auto_adjust=True, progress=False)
        if not isinstance(df, pd.DataFrame) or df.empty or "Close" not in df.columns:
            return jsonify({"error": "Could not download historical prices for those tickers."}), 404

        close_raw = pd.DataFrame(df["Close"])
        valid_cols = [t for t in tickers if t in close_raw.columns]
        close_df = close_raw[valid_cols]
        res = run_portfolio_lab(close_df, capital=capital, forecast_days=forecast_days)
        res["currency"] = "₹" if all(t.endswith((".NS", ".BO")) or t in INDIAN_INDICES for t in tickers) else "$"
        return jsonify(res)
    except ValueError as ve:
        return jsonify({"error": str(ve)}), 400
    except Exception as exc:
        traceback.print_exc()
        return jsonify({"error": f"Portfolio engine error: {str(exc)}"}), 500

@app.errorhandler(Exception)
def handle_unhandled_error(err):
    return f"<pre style='background:#070A0F;color:#FF3B5C;padding:24px;'>{traceback.format_exc()}</pre>", 500

if __name__ == "__main__":
    app.run(debug=True)
