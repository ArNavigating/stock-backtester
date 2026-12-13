import os
import sys
from flask import Flask, render_template, request
import yfinance as yf

sys.path.append(os.path.dirname(__file__))
from strategies import run_ml_backtest

app = Flask(__name__, template_folder="../templates", static_folder="../static")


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
    }

    if request.method == "POST":
        form_data["ticker"] = request.form.get("ticker", "RELIANCE.NS").strip().upper()
        form_data["period"] = request.form.get("period", "2y")
        form_data["capital"] = float(request.form.get("capital", 100000))
        form_data["n_estimators"] = int(request.form.get("n_estimators", 200))
        form_data["confidence"] = float(request.form.get("confidence", 53))
        form_data["fee_pct"] = float(request.form.get("fee_pct", 0.05))

        try:
            df = yf.download(
                form_data["ticker"],
                period=form_data["period"],
                auto_adjust=True,
                progress=False,
            )

            if df.empty:
                error = f"TICKER NOT FOUND: '{form_data['ticker']}'. TRY RELIANCE.NS, TCS.NS, OR AAPL."
            else:
                raw = run_ml_backtest(
                    df=df,
                    capital=form_data["capital"],
                    n_estimators=form_data["n_estimators"],
                    confidence_threshold=form_data["confidence"] / 100.0,
                    fee_pct=form_data["fee_pct"],
                )

                currency = "₹" if form_data["ticker"].endswith((".NS", ".BO")) else "$"
                buy_hold_value = form_data["capital"] * (1.0 + raw["buy_hold_return"] / 100.0)
                alpha = round(raw["strategy_return"] - raw["buy_hold_return"], 2)

                results = {
                    "ticker": form_data["ticker"],
                    "period": form_data["period"].upper(),
                    "currency": currency,
                    "initial_capital": f"{form_data['capital']:,.2f}",
                    "final_value": f"{raw['final_value']:,.2f}",
                    "strategy_return": raw["strategy_return"],
                    "buy_hold_value": f"{buy_hold_value:,.2f}",
                    "buy_hold_return": raw["buy_hold_return"],
                    "alpha": alpha,
                    "trades": raw["trades"],
                    "accuracy_pct": round(raw["accuracy"] * 100, 1),
                    "max_drawdown": raw["max_drawdown"],
                    "sharpe_ratio": raw["sharpe_ratio"],
                    "importances": raw["importances"],
                    "dates": raw["dates"],
                    "equity_curve": raw["equity_curve"],
                    "buy_hold_curve": raw["buy_hold_curve"],
                    "beat_market": raw["strategy_return"] > raw["buy_hold_return"],
                }

        except ValueError as ve:
            error = str(ve)
        except Exception as e:
            error = f"EXECUTION ERROR: {str(e)}"

    return render_template("index.html", results=results, error=error, form=form_data)


if __name__ == "__main__":
    app.run(debug=True)

