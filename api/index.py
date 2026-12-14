from flask import Flask, jsonify, render_template, request
import os
import sys
import traceback
from flask import Flask, render_template, request
import yfinance as yf

# Vercel serverless filesystem is read-only outside /tmp
try:
    yf.set_tz_cache_location("/tmp")
except Exception:
    pass

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(CURRENT_DIR)
if CURRENT_DIR not in sys.path:
    sys.path.insert(0, CURRENT_DIR)

from strategies import run_quant_forecast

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
                )

                is_inr = form_data["ticker"].endswith((".NS", ".BO")) or form_data["ticker"] in INDIAN_INDICES
                currency = "₹" if is_inr else "$"

                buy_hold_value = form_data["capital"] * (1.0 + raw["buy_hold_return"] / 100.0)
                alpha = round(raw["strategy_return"] - raw["buy_hold_return"], 2)

                close_col = df["Close"].iloc[-1]
                last_price = float(close_col.item() if hasattr(close_col, "item") else close_col)

                results = {
                    "ticker": form_data["ticker"],
                    "period": form_data["period"].upper(),
                    "currency": currency,
                    "last_price": f"{last_price:,.2f}",
                    "initial_capital": f"{form_data['capital']:,.2f}",
                    "final_value": f"{raw['final_value']:,.2f}",
                    "strategy_return": raw["strategy_return"],
                    "buy_hold_value": f"{buy_hold_value:,.2f}",
                    "buy_hold_return": raw["buy_hold_return"],
                    "alpha": alpha,
                    "trades": raw["trades"],
                    "accuracy_pct": round(raw["accuracy"] * 100, 1),
                    "gb_accuracy_pct": round(raw["gb_accuracy"] * 100, 1),
                    "max_drawdown": raw["max_drawdown"],
                    "sharpe_ratio": raw["sharpe_ratio"],
                    "importances": raw["importances"],
                    "dates": raw["dates"],
                    "equity_curve": raw["equity_curve"],
                    "buy_hold_curve": raw["buy_hold_curve"],
                    "beat_market": raw["strategy_return"] > raw["buy_hold_return"],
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
                    "kelly_pct": round(raw["kelly_fraction"] * 100, 1),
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

@app.errorhandler(Exception)
def handle_unhandled_error(err):
    return f"<pre style='background:#070A0F;color:#FF3B5C;padding:24px;'>{traceback.format_exc()}</pre>", 500

@app.route("/api/run", methods=["POST"])
def api_run():
    data = request.get_json(silent=True) or {}
    ticker = str(data.get("ticker", "RELIANCE.NS")).strip().upper()
    period = str(data.get("period", "2y"))
    capital = float(data.get("capital", 100000))
    n_estimators = int(data.get("n_estimators", 200))
    confidence = float(data.get("confidence", 53))
    fee_pct = float(data.get("fee_pct", 0.05))
    forecast_days = int(data.get("forecast_days", 60))
    n_sims = int(data.get("n_sims", 1000))

    try:
        df = yf.download(ticker, period=period, auto_adjust=True, progress=False)
        if df is None or df.empty:
            return jsonify({"error": f"TICKER NOT FOUND: '{ticker}'. TRY RELIANCE.NS, NVDA, OR ^NSEI."}), 404

        raw = run_quant_forecast(
            df=df,
            capital=capital,
            forecast_days=forecast_days,
            n_sims=n_sims,
            n_estimators=n_estimators,
            confidence_threshold=confidence / 100.0,
            fee_pct=fee_pct,
        )

        is_inr = ticker.endswith((".NS", ".BO")) or ticker in INDIAN_INDICES
        currency = "₹" if is_inr else "$"
        buy_hold_value = capital * (1.0 + raw["buy_hold_return"] / 100.0)
        alpha = round(raw["strategy_return"] - raw["buy_hold_return"], 2)

        close_col = df["Close"].iloc[-1]
        last_price = float(close_col.item() if hasattr(close_col, "item") else close_col)

        return jsonify({
            "ticker": ticker,
            "period": period.upper(),
            "currency": currency,
            "last_price": f"{last_price:,.2f}",
            "final_value": f"{raw['final_value']:,.2f}",
            "strategy_return": raw["strategy_return"],
            "buy_hold_value": f"{buy_hold_value:,.2f}",
            "buy_hold_return": raw["buy_hold_return"],
            "alpha": alpha,
            "trades": raw["trades"],
            "accuracy_pct": round(raw["accuracy"] * 100, 1),
            "gb_accuracy_pct": round(raw["gb_accuracy"] * 100, 1),
            "max_drawdown": raw["max_drawdown"],
            "sharpe_ratio": raw["sharpe_ratio"],
            "importances": raw["importances"],
            "dates": raw["dates"],
            "equity_curve": raw["equity_curve"],
            "buy_hold_curve": raw["buy_hold_curve"],
            "beat_market": raw["strategy_return"] > raw["buy_hold_return"],
            "forecast_days": forecast_days,
            "n_sims": n_sims,
            "forecast_dates": raw["forecast_dates"],
            "mc_median": raw["mc_median"],
            "mc_bull_95": raw["mc_bull_95"],
            "mc_bear_5": raw["mc_bear_5"],
            "mc_median_end": f"{raw['mc_median'][-1]:,.2f}",
            "mc_bull_end": f"{raw['mc_bull_95'][-1]:,.2f}",
            "mc_bear_end": f"{raw['mc_bear_5'][-1]:,.2f}",
            "prob_profit": raw["prob_profit"],
            "var_95_pct": raw["var_95_pct"],
            "kelly_pct": round(raw["kelly_fraction"] * 100, 1),
            "ml_prob_up_pct": round(raw["ml_prob_up"] * 100, 1),
            "mu_annual_pct": round(raw["mu_annual"] * 100, 1),
            "sigma_annual_pct": round(raw["sigma_annual"] * 100, 1),
        })
    except ValueError as ve:
        return jsonify({"error": str(ve)}), 400
    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": f"EXECUTION ERROR: {str(e)}"}), 500

if __name__ == "__main__":
    app.run(debug=True)
