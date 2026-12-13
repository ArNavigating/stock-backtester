import os
import sys
from flask import Flask, render_template, request
import yfinance as yf

# Ensures 'strategies.py' is found both locally and on Vercel
sys.path.append(os.path.dirname(__file__))
from strategies import run_ml_backtest

app = Flask(__name__, template_folder="../templates", static_folder="../static")

@app.route("/", methods=["GET", "POST"])
def home():
    results = None
    error = None

    # Default values shown when the page first loads
    form_data = {
        "ticker": "RELIANCE.NS",
        "period": "2y",
        "capital": 100000,
        "n_estimators": 200,
    }

    if request.method == "POST":
        form_data["ticker"] = request.form.get("ticker", "RELIANCE.NS").strip().upper()
        form_data["period"] = request.form.get("period", "2y")
        form_data["capital"] = float(request.form.get("capital", 100000))
        form_data["n_estimators"] = int(request.form.get("n_estimators", 200))

        try:
            # Download historical stock data
            df = yf.download(
                form_data["ticker"],
                period=form_data["period"],
                auto_adjust=True,
                progress=False,
            )

            if df.empty:
                error = f"No data found for '{form_data['ticker']}'. Try RELIANCE.NS, TCS.NS, or AAPL."
            else:
                # Call Claude's exact function from strategies.py
                raw = run_ml_backtest(
                    df=df,
                    capital=form_data["capital"],
                    n_estimators=form_data["n_estimators"],
                )

                # Calculate extra display metrics for the UI
                currency = "₹" if form_data["ticker"].endswith((".NS", ".BO")) else "$"
                buy_hold_value = form_data["capital"] * (1.0 + raw["buy_hold_return"] / 100.0)
                alpha = round(raw["strategy_return"] - raw["buy_hold_return"], 2)

                results = {
                    "ticker": form_data["ticker"],
                    "period": form_data["period"],
                    "currency": currency,
                    "initial_capital": f"{form_data['capital']:,.2f}",
                    "final_value": f"{raw['final_value']:,.2f}",
                    "strategy_return": raw["strategy_return"],
                    "buy_hold_value": f"{buy_hold_value:,.2f}",
                    "buy_hold_return": raw["buy_hold_return"],
                    "alpha": alpha,
                    "trades": raw["trades"],
                    "accuracy_pct": round(raw["accuracy"] * 100, 2),
                    "beat_market": raw["strategy_return"] > raw["buy_hold_return"],
                }

        except ValueError as ve:
            # Catches friendly validation errors raised inside strategies.py (e.g., < 100 rows)
            error = str(ve)
        except Exception as e:
            error = f"Something went wrong: {str(e)}"

    return render_template("index.html", results=results, error=error, form=form_data)

if __name__ == "__main__":
    app.run(debug=True)
