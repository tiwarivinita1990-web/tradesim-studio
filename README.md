# TradeSim Studio

World-class **Options Algo Strategy Builder, Multi-Leg Options & Technical Backtester, Bar-Replay Paper Trader, CSV Tradebook Journal, 2026 India F&O Charges Calculator, and Encrypted Trade Socket Bridge**.

## Modules Included
1. **Options Strategy Builder, Closest-Premium/Delta & Payoff:** Build multi-leg options strategies with `ATM Offset`, `Closest Premium (₹)`, or `Target Delta (Δ)` leg resolution, per-leg `SL % / Target % / Trail SL % / Re-Entry`, strategy-level `Move SL to Cost on opposite leg hit`, `Overall Max Loss / Profit Target`, Black-Scholes T+0 curve & Log-normal POP%, plus 1-click **Backtest** or **Deploy Paper/Live Algo**.
2. **Multi-Leg Options & Technical Strategy Backtester:** Simulates built Options Algo strategies across intraday expiry cycles with **Mon–Fri Day-of-Week breakdown**, leg-wise SL/Trail/Re-entry/SL-to-Cost execution, April 2026 statutory charges, SQLite run saving (`/api/backtests/save`), plus indicator engines (EMA Crossover, SuperTrend ATR, ORB, RSI) on `LightweightCharts`.
3. **Bar-Replay Paper Trader:** Candle-by-candle market replay with virtual ₹5,00,000, auto SL/Target price lines, and persistent history.
4. **CSV Tradebook Journal & Mistake Detector:** Zerodha/Broker tradebook CSV analysis with daily P&L heatmap calendar and time-of-day / overtrading diagnostics.
5. **2026 Charges & Risk Kill-Switch:** Post-April 2026 Budget STT (`0.15%` Options, `0.05%` Futures) + exact lot position sizing (`NIFTY 65`, `BANKNIFTY 30`, `FINNIFTY 60`, `SENSEX 20/25`, `MIDCPNIFTY 120`).
6. **Trade Socket & Algo Runner (`backend/`):** FastAPI + WebSocket tick engine (`WS /ws/ticks`), Fernet-encrypted API credential vault (`backend/.vault.json`), SQLite persistence (`backend/tradesim.db` storing `orders`, `risk_config`, `strategies`, `backtest_runs`), Options Algo engine (`/api/algo/deploy`, `/toggle`, `/squareoff`), Trailing SL / SL-to-Cost / Re-entry watcher, 1-click ATM Straddle, and Daily MTM Kill-Switch (`Zerodha Kite v3`, `DhanHQ v2`, `Upstox v2/v3`, `FYERS v3`, plus zero-risk Sandbox mode).

## Quick Start
```bash
# 1. Frontend (Static Build + Preview)
npm install
npm run build
npm run dev          # Serves dist/ on http://localhost:4174

# 2. Trade Socket Backend (Optional for Live Broker API, Options Algo Runner & WebSocket)
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn server:app --host 0.0.0.0 --port 8000
```
