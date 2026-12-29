# TradeSim Studio

World-class **Options Algo Strategy Builder, Multi-Leg Options & Technical Backtester, Bar-Replay Paper Trader, CSV Tradebook Journal, 2026 India F&O Charges Calculator, and Encrypted Trade Socket Bridge**.

## Modules Included
1. **Options Strategy Builder, Option Chain & Payoff (`+B/+S`):** Build multi-leg options strategies with `ATM Offset`, `% of Spot`, `× Straddle Width`, `Closest ₹`, or `Target Δ` selection; click-to-add **Interactive Option Chain Drawer**; leg-level `SL % / Target % / Trail % / Re-Entry / Wait & Trade (W&T %)`; strategy-level `All-Legs vs Only-Hit-Leg Square-Off`, `Protect The Profit` lock floor, `Active Trading Weekdays`, **Hedged SPAN Margin Estimator**, `localStorage` Save/Load & JSON Import/Export.
2. **Multi-Leg Options & Technical Strategy Lab + Spot/VIX Market DB:** Backtests against **24,800 SQLite & preloaded Heston VIX–Spot bars** (`NIFTY_VIX_1Y`, `BANKNIFTY_VIX_1Y`, `CRASH_60D`, `CALM_60D`, custom regime generator & CSV importer) using 252 trading-day BS annualization, **NSE Put-Skew IV**, India VIX chart, `Wait & Trade`, `Protect The Profit`, weekday filters, **ROI %, Return/MDD, Streaks, Underwater DD, Monthly Breakup & Variant A/B Compare**, plus technical indicators.
3. **Bar-Replay Paper Trader:** Candle-by-candle market replay with virtual ₹5,00,000, auto SL/Target price lines, and persistent history.
4. **CSV Tradebook Journal & Mistake Detector:** Zerodha/Broker tradebook CSV analysis with daily P&L heatmap calendar and time-of-day / overtrading diagnostics.
5. **2026 Charges & Risk Kill-Switch:** Post-April 2026 Budget STT (`0.15%` Options, `0.05%` Futures) + exact lot position sizing (`NIFTY 65`, `BANKNIFTY 30`, `FINNIFTY 60`, `SENSEX 20/25`, `MIDCPNIFTY 120`).
6. **Trade Socket, Algo Engine & TradingView Webhook (`backend/`):** FastAPI + WebSocket tick engine (`WS /ws/ticks`), Fernet-encrypted API credential vault (`backend/.vault.json`), SQLite persistence (`backend/tradesim.db`), Options Algo runner (`/api/algo/deploy`, `/toggle`, `/squareoff`), `ALL_LEGS` & `Protect The Profit` risk watchers, **TradingView/Chartink Webhook (`POST /api/webhook/tradingview`)**, 1-click ATM Straddle, and Daily MTM Kill-Switch (`Zerodha Kite v3`, `DhanHQ v2`, `Upstox v2/v3`, `FYERS v3`, plus zero-risk Sandbox mode).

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
