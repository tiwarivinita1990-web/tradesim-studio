import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const BASE_URL = (process.env.SITE_URL || 'https://tradesim.studio').replace(/\/$/, '');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(src, dest) {
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderLayout({ basePath, title, description, canonicalPath, activeNav, bodyContent }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(BASE_URL + canonicalPath)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
  <meta property="og:site_name" content="TradeSim Studio">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(BASE_URL + canonicalPath)}">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'TradeSim Studio',
    url: BASE_URL + '/',
    applicationCategory: 'FinanceApplication',
    operatingSystem: 'All',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
    description: 'Free Indian options strategy builder, historical backtester, paper trader, and broker trade journal with Dec 2026 lot sizes and STT.'
  })}</script>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%231E3A8A'/%3E%3Ctext x='50%25' y='55%25' dominant-baseline='middle' text-anchor='middle' fill='white' font-family='monospace' font-weight='700' font-size='13'%3ETS%3C/text%3E%3C/svg%3E">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="${basePath}assets/main.css">
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a href="${basePath}index.html" class="brand">
        <span class="brand-mark">TS</span>
        <span>TradeSim Studio</span>
      </a>
      <nav class="nav-links" aria-label="Primary">
        <a class="nav-link ${activeNav === 'terminal' ? 'is-active' : ''}" href="${basePath}index.html">Quant Terminal</a>
        <a class="nav-link ${activeNav === 'bridge' ? 'is-active' : ''}" href="${basePath}broker-bridge/index.html">Broker WebSocket Plan</a>
        <a class="nav-link ${activeNav === 'about' ? 'is-active' : ''}" href="${basePath}about/index.html">About</a>
        <a class="nav-link ${activeNav === 'disclaimer' ? 'is-active' : ''}" href="${basePath}disclaimer/index.html">SEBI &amp; Risk Disclaimer</a>
      </nav>
      <div class="status-chip mono">Dec 2026 Lots &amp; STT Ready</div>
    </div>
  </header>

  <main class="container">
    ${bodyContent}
  </main>

  <section id="customer-feedback-section" class="cpfb-section container" data-repo="tradesim-studio" data-project="TradeSim Studio" data-api-port="8000" data-lang="en" data-theme="dark"></section>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div><strong>TradeSim Studio</strong> — Simulation, Backtesting, Trade Journal &amp; 2026 F&amp;O Risk Analytics. Educational software only — not SEBI investment advice.</div>
      <div class="footer-links">
        <a href="${basePath}index.html">Terminal</a>
        <a href="${basePath}broker-bridge/index.html">Phase-2 Broker Architecture</a>
        <a href="${basePath}privacy/index.html">Privacy</a>
        <a href="${basePath}disclaimer/index.html">Disclaimer</a>
        <a href="${basePath}sitemap.xml">Sitemap</a>
      </div>
    </div>
  </footer>

  <script>window.__TS_BASE__ = ${JSON.stringify(basePath)};</script>
  <script src="${basePath}assets/vendor/lightweight-charts.standalone.production.js"></script>
  <script src="${basePath}assets/js/core.js"></script>
  <script src="${basePath}assets/js/market-archive.js"></script>
  <script src="${basePath}assets/js/options-sim.js"></script>
  <script src="${basePath}assets/js/backtester.js"></script>
  <script src="${basePath}assets/js/paper-trader.js"></script>
  <script src="${basePath}assets/js/journal.js"></script>
  <script src="${basePath}assets/js/risk-calc.js"></script>
  <script src="${basePath}assets/js/broker-terminal.js"></script>
  <script src="${basePath}assets/js/feedback-widget.js" defer></script>
  <script>
    document.addEventListener('DOMContentLoaded', function () {
      if (!window.TradeSim) return;
      window.TradeSim.initShell();
      window.TradeSim.initOptionsSim();
      window.TradeSim.initBacktester();
      window.TradeSim.initPaperTrader();
      window.TradeSim.initJournal();
      window.TradeSim.initRiskCalculator();
      window.TradeSim.initBrokerTerminal();
    });
  </script>
</body>
</html>`;
}

function buildTerminalPage() {
  const body = `
    <section class="page-hero">
      <h1 class="hero-title">Institutional-grade options payoff, backtesting, candle-replay &amp; trade journal — in one desk.</h1>
      <p class="hero-subtitle">Built with updated December 2026 NSE/BSE lot sizes (NIFTY 65, BANKNIFTY 30, SENSEX 20/25) and post-Budget 2026 STT rates (0.15% Options, 0.05% Futures). Runs locally in your browser with zero paywalls.</p>
    </section>

    <div class="module-tabs" role="tablist" aria-label="Trading Modules">
      <button type="button" class="module-tab-btn is-active" data-module-tab="options" id="tab-btn-options" role="tab" aria-selected="true">1. Options Strategy Builder</button>
      <button type="button" class="module-tab-btn" data-module-tab="backtest" id="tab-btn-backtest" role="tab" aria-selected="false">2. Options &amp; Algo Backtester</button>
      <button type="button" class="module-tab-btn" data-module-tab="paper" id="tab-btn-paper" role="tab" aria-selected="false">3. Bar-Replay Paper Trader</button>
      <button type="button" class="module-tab-btn" data-module-tab="journal" id="tab-btn-journal" role="tab" aria-selected="false">4. CSV Trade Journal &amp; Leaks</button>
      <button type="button" class="module-tab-btn" data-module-tab="risk" id="tab-btn-risk" role="tab" aria-selected="false">5. 2026 Charges &amp; Risk Sizer</button>
      <button type="button" class="module-tab-btn" data-module-tab="broker" id="tab-btn-broker" role="tab" aria-selected="false">6. Trade Socket &amp; Algo Runner</button>
    </div>

    <div class="terminal-shell">
      <!-- MODULE 1: OPTIONS STRATEGY BUILDER, PAYOFF & ALGO DEPLOY -->
      <section class="module-panel is-active" data-module-panel="options" id="panel-options">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Options Algo Strategy Builder, Closest-Premium/Delta &amp; Live Payoff</h2>
            <p class="panel-desc">Build multi-leg options strategies with ATM / Closest-₹ / Target-Δ selection, leg SL/Target/Trail/Re-entry, SL-to-Cost, then Backtest or Deploy 1-click.</p>
          </div>
          <div class="preset-strip" style="margin:0;">
            <button type="button" class="chip-btn is-active" data-opt-preset="iron-condor" id="opt-preset-ic">Iron Condor</button>
            <button type="button" class="chip-btn" data-opt-preset="straddle" id="opt-preset-straddle">Short Straddle</button>
            <button type="button" class="chip-btn" data-opt-preset="bull-call" id="opt-preset-bullcall">Bull Call Spread</button>
            <button type="button" class="chip-btn" data-opt-preset="strangle" id="opt-preset-strangle">₹90 Strangle</button>
          </div>
        </div>

        <div class="split-grid">
          <div class="well">
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--border);">
              <select id="opt-saved-sel" class="select" style="flex:1;min-width:160px;font-size:12px;padding:6px 8px;">
                <option value="">-- Load Saved Strategy --</option>
              </select>
              <button id="opt-save-strat-btn" type="button" class="btn btn-secondary btn-sm">Save</button>
              <button id="opt-export-json-btn" type="button" class="btn btn-secondary btn-sm">Export JSON</button>
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;margin:0;">
                Import JSON
                <input id="opt-import-json-in" type="file" accept=".json,application/json" style="display:none;">
              </label>
            </div>

            <div class="controls-grid">
              <div class="field full">
                <label for="opt-strat-name">Strategy Name</label>
                <input id="opt-strat-name" class="input" type="text" value="Weekly Iron Condor Hedge">
              </div>
              <div class="field">
                <label for="opt-index">Underlying Index (Dec 2026 Lots)</label>
                <select id="opt-index" class="select">
                  <option value="NIFTY">NIFTY 50 (Lot: 65)</option>
                  <option value="BANKNIFTY">BANK NIFTY (Lot: 30)</option>
                  <option value="FINNIFTY">FIN NIFTY (Lot: 60)</option>
                  <option value="SENSEX_DEC">SENSEX Dec 2026 (Lot: 20)</option>
                  <option value="SENSEX_JAN27">SENSEX Jan 2027+ (Lot: 25)</option>
                  <option value="MIDCPNIFTY">MIDCAP NIFTY (Lot: 120)</option>
                </select>
              </div>
              <div class="field">
                <label for="opt-spot">Current Spot Price</label>
                <input id="opt-spot" class="input mono" type="number" value="25500">
              </div>
              <div class="field">
                <label for="opt-dte">Days to Expiry: <span id="opt-dte-val" class="mono">6 DTE</span></label>
                <input id="opt-dte" type="range" min="0" max="30" value="6">
              </div>
              <div class="field">
                <label for="opt-iv-shift">IV Shift: <span id="opt-iv-val" class="mono">+0%</span></label>
                <input id="opt-iv-shift" type="range" min="-10" max="15" step="0.5" value="0">
              </div>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:6px;flex-wrap:wrap;">
              <span style="font-size:12px;font-weight:700;color:var(--ink-secondary);">Strategy Legs (ATM / % Spot / × Straddle / ₹ / Δ + W&amp;T%)</span>
              <div style="display:flex;gap:6px;">
                <button id="opt-chain-toggle" type="button" class="btn btn-secondary btn-sm">Open Option Chain (+B/+S)</button>
                <button id="opt-add-leg" type="button" class="btn btn-secondary btn-sm">+ Add Leg</button>
              </div>
            </div>

            <div id="opt-chain-drawer" class="oc-drawer" style="display:none;">
              <table class="oc-table">
                <thead>
                  <tr><th>Call (+B/+S)</th><th>CE ₹</th><th>CE Δ</th><th>Strike</th><th>PE Δ</th><th>PE ₹</th><th>Put (+B/+S)</th></tr>
                </thead>
                <tbody id="opt-chain-body"></tbody>
              </table>
            </div>

            <div id="opt-legs-wrap" class="leg-list"></div>

            <div class="algo-rule-box">
              <div style="font-size:11.5px;font-weight:800;color:var(--ink);margin-bottom:8px;">Strategy Execution, Square-Off &amp; Protect-The-Profit Rules</div>
              <div class="controls-grid four">
                <div class="field">
                  <label for="opt-entry-time">Entry Time</label>
                  <input id="opt-entry-time" class="input mono" type="text" value="09:20">
                </div>
                <div class="field">
                  <label for="opt-exit-time">Exit Time</label>
                  <input id="opt-exit-time" class="input mono" type="text" value="15:15">
                </div>
                <div class="field">
                  <label for="opt-overall-sl">Overall SL (₹)</label>
                  <input id="opt-overall-sl" class="input mono" type="number" value="4000">
                </div>
                <div class="field">
                  <label for="opt-overall-tp">Overall Target (₹)</label>
                  <input id="opt-overall-tp" class="input mono" type="number" value="8000">
                </div>
                <div class="field">
                  <label for="opt-sqoff-mode">SL Square-Off Mode</label>
                  <select id="opt-sqoff-mode" class="select">
                    <option value="ONE_LEG">Close Only Hit Leg</option>
                    <option value="ALL_LEGS">Square-Off All Legs on SL</option>
                  </select>
                </div>
                <div class="field">
                  <label for="opt-lock-trigger">Lock When Profit ≥ (₹)</label>
                  <input id="opt-lock-trigger" class="input mono" type="number" value="4000">
                </div>
                <div class="field">
                  <label for="opt-lock-min">Min Profit Lock (₹)</label>
                  <input id="opt-lock-min" class="input mono" type="number" value="1500">
                </div>
                <div class="field">
                  <label for="opt-slippage">Backtest Slippage</label>
                  <select id="opt-slippage" class="select">
                    <option value="0">0%</option>
                    <option value="0.25">0.25%</option>
                    <option value="0.5" selected>0.5%</option>
                    <option value="1">1.0%</option>
                  </select>
                </div>
                <div class="field full">
                  <label>Active Trading Weekdays</label>
                  <div class="weekday-strip">
                    <label class="day-pill"><input id="opt-day-mon" type="checkbox" checked> Mon</label>
                    <label class="day-pill"><input id="opt-day-tue" type="checkbox" checked> Tue</label>
                    <label class="day-pill"><input id="opt-day-wed" type="checkbox" checked> Wed</label>
                    <label class="day-pill"><input id="opt-day-thu" type="checkbox" checked> Thu</label>
                    <label class="day-pill"><input id="opt-day-fri" type="checkbox" checked> Fri</label>
                    <button id="opt-expiry-only-btn" type="button" class="btn btn-secondary btn-sm" style="margin-left:auto;">Expiry Only</button>
                  </div>
                </div>
                <div class="field full">
                  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                    <input id="opt-sl-to-cost" type="checkbox" checked style="width:15px;height:15px;accent-color:var(--accent);">
                    <span>Move Remaining Leg SL to Cost when opposite leg hits SL</span>
                  </label>
                </div>
              </div>
              <div class="btn-row" style="margin-top:10px;">
                <button id="opt-to-backtest-btn" type="button" class="btn btn-primary btn-sm">Backtest This Strategy →</button>
                <button id="opt-deploy-paper-btn" type="button" class="btn btn-bull btn-sm">Deploy Paper Algo (Live WS)</button>
                <button id="opt-deploy-live-btn" type="button" class="btn btn-bear btn-sm">Deploy Live Broker Algo</button>
              </div>
            </div>
          </div>

          <div>
            <div class="kpi-grid five">
              <div class="kpi-box"><span class="kpi-label">Max Profit</span><span id="opt-max-profit" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Max Loss</span><span id="opt-max-loss" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Prob. of Profit</span><span id="opt-pop" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Breakeven(s)</span><span id="opt-breakeven" class="kpi-val" style="font-size:13px;">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Greeks (Spot)</span><span id="opt-net-greeks" class="kpi-val" style="font-size:12.5px;">—</span></div>
            </div>
            <div class="kpi-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:8px;">
              <div class="kpi-box"><span class="kpi-label">Est. SPAN Margin (Hedged)</span><span id="opt-est-margin" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Net Premium Cashflow</span><span id="opt-net-premium" class="kpi-val">—</span></div>
            </div>
            <div class="chart-wrap">
              <canvas id="opt-payoff-canvas" class="payoff-canvas"></canvas>
            </div>
          </div>
        </div>
      </section>

      <!-- MODULE 2: STRATEGY BACKTESTER -->
      <section class="module-panel" data-module-panel="backtest" id="panel-backtest">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Multi-Leg Options Backtester &amp; Technical Strategy Lab</h2>
            <p class="panel-desc">Simulate your built Options Algo across intraday expiry cycles with weekday analytics, OR test EMA, SuperTrend, ORB &amp; RSI with April 2026 STT.</p>
          </div>
          <div class="btn-row" style="margin:0;">
            <button id="bt-run-btn" type="button" class="btn btn-primary">Run Backtest</button>
            <button id="bt-save-compare-btn" type="button" class="btn btn-secondary">Pin as Variant A</button>
            <button id="bt-save-run-btn" type="button" class="btn btn-secondary">Save to SQLite</button>
            <button id="bt-export-btn" type="button" class="btn btn-secondary">Export Trade CSV</button>
          </div>
        </div>
        <div id="bt-save-msg" class="mono" style="font-size:12px;color:var(--bull);margin-bottom:8px;"></div>

        <div class="split-grid">
          <div class="well">
            <div class="controls-grid">
              <div class="field full">
                <label for="bt-mode">Backtest Engine Mode</label>
                <select id="bt-mode" class="select">
                  <option value="options">Multi-Leg Options Builder Strategy (AlgoTest Style)</option>
                  <option value="indicators" selected>Technical Indicator Strategy (EMA / SuperTrend / ORB / RSI)</option>
                </select>
              </div>

              <div class="field full">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap;">
                  <label for="bt-db-source" style="margin:0;">Market &amp; India VIX Database</label>
                  <span id="bt-db-badge" class="status-chip mono" style="font-size:10.5px;padding:2px 7px;">Heston VIX-Spot Synth Ready</span>
                </div>
                <select id="bt-db-source" class="select">
                  <option value="SYNTH:ALL_WEATHER">VIX–Spot DB • All-Weather Mixed (VIX ~14.8, ρ -0.68)</option>
                  <option value="SYNTH:CALM_LOW_VIX">VIX–Spot DB • Low-VIX Theta Range (VIX ~11.4)</option>
                  <option value="SYNTH:CRASH_SPIKE">VIX–Spot DB • Crash &amp; VIX Spike (VIX 15→29)</option>
                  <option value="SYNTH:TRENDING_BULL">VIX–Spot DB • Steady Bull Trend (VIX ~13.6)</option>
                </select>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px;">
                  <div>
                    <label for="bt-vix-base" style="font-size:10.5px;color:var(--ink-secondary);display:block;margin-bottom:2px;">Target Base VIX</label>
                    <input id="bt-vix-base" class="input mono" type="number" step="0.5" min="8" max="40" value="14.8">
                  </div>
                  <div>
                    <label for="bt-vix-rho" style="font-size:10.5px;color:var(--ink-secondary);display:block;margin-bottom:2px;">Spot–VIX Corr (ρ)</label>
                    <input id="bt-vix-rho" class="input mono" type="number" step="0.05" min="-0.92" max="-0.15" value="-0.68">
                  </div>
                </div>
                <div class="btn-row" style="margin-top:6px;">
                  <button id="bt-db-gen-toggle" type="button" class="btn btn-secondary btn-sm">+ DB Studio / Import CSV</button>
                  <button id="bt-db-export-csv-btn" type="button" class="btn btn-secondary btn-sm">Download Spot+VIX CSV</button>
                </div>

                <div id="bt-db-gen-box" class="algo-rule-box" style="display:none;margin-top:8px;">
                  <div style="font-size:11.5px;font-weight:800;margin-bottom:6px;">Generate Custom SQLite Regime or Import Historical CSV</div>
                  <div class="controls-grid">
                    <div class="field full">
                      <label for="bt-db-gen-name">Custom Dataset Label</label>
                      <input id="bt-db-gen-name" class="input" type="text" value="Budget Shock VIX Test (90d)">
                    </div>
                    <div class="field">
                      <label for="bt-db-gen-regime">Regime Model</label>
                      <select id="bt-db-gen-regime" class="select">
                        <option value="ALL_WEATHER">All-Weather Mixed</option>
                        <option value="CALM_LOW_VIX">Low-VIX Calm (&lt;13)</option>
                        <option value="CRASH_SPIKE" selected>Crash &amp; VIX Spike (&gt;26)</option>
                        <option value="TRENDING_BULL">Bull Trend</option>
                      </select>
                    </div>
                    <div class="field">
                      <label for="bt-db-gen-sessions">Sessions (Days)</label>
                      <input id="bt-db-gen-sessions" class="input mono" type="number" min="15" max="250" value="90">
                    </div>
                  </div>
                  <div class="btn-row" style="margin-top:6px;">
                    <button id="bt-db-gen-save-btn" type="button" class="btn btn-primary btn-sm">Generate &amp; Store in DB</button>
                    <label class="btn btn-secondary btn-sm" style="cursor:pointer;margin:0;">
                      Import Spot+VIX CSV
                      <input id="bt-db-csv-file" type="file" accept=".csv,text/csv" style="display:none;">
                    </label>
                  </div>
                </div>
              </div>

              <div id="bt-opt-controls" style="display:none;">
                <div class="field full">
                  <label>Active Options Strategy (Synced from Tab 1)</label>
                  <div id="bt-opt-summary" class="insight-card" style="font-size:12.5px;margin:0;">Weekly Iron Condor Hedge</div>
                </div>
                <div class="field full">
                  <label for="bt-opt-sessions">Simulated / DB Sessions (40 Intraday Bars/Day + Put Skew)</label>
                  <select id="bt-opt-sessions" class="select">
                    <option value="15">15 Sessions (3 Weeks)</option>
                    <option value="30" selected>30 Sessions (6 Weeks)</option>
                    <option value="60">60 Sessions (Quarterly)</option>
                    <option value="120">120 Sessions (Half-Year)</option>
                    <option value="250">250 Sessions (Full 1-Yr DB)</option>
                  </select>
                </div>
              </div>

              <div id="bt-ind-controls" style="display:contents;">
                <div class="field full">
                  <label for="bt-dataset">Quick Preset / Historical Feed</label>
                  <select id="bt-dataset" class="select">
                    <option value="ACTIVE_DB">Use Active Market &amp; VIX DB Selection Above</option>
                    <option value="NIFTY_5M">NIFTY 50 — VIX-Coupled 15 Sessions</option>
                    <option value="BANKNIFTY_5M">BANK NIFTY — VIX-Coupled 15 Sessions</option>
                    <option value="NIFTY_DAILY">NIFTY 50 — 60-Session Bull + VIX</option>
                  </select>
                </div>
                <div class="field full">
                  <label for="bt-csv-input">Or Upload Custom OHLCV CSV (date,open,high,low,close)</label>
                  <input id="bt-csv-input" class="input" type="file" accept=".csv,text/csv">
                </div>
                <div class="field full">
                  <label for="bt-strategy">Algorithmic Strategy</label>
                  <select id="bt-strategy" class="select">
                    <option value="ema">EMA Crossover (Trend Following)</option>
                    <option value="supertrend">SuperTrend ATR Breakout</option>
                    <option value="orb">Opening Range Breakout (ORB Intraday)</option>
                    <option value="rsi">RSI Mean Reversion</option>
                  </select>
                </div>
                <div class="field">
                  <label id="bt-p1-label" for="bt-p1">Fast EMA Period</label>
                  <input id="bt-p1" class="input mono" type="number" value="9">
                </div>
                <div class="field">
                  <label id="bt-p2-label" for="bt-p2">Slow EMA Period</label>
                  <input id="bt-p2" class="input mono" type="number" value="21">
                </div>
                <div class="field">
                  <label for="bt-qty">Quantity (Units)</label>
                  <input id="bt-qty" class="input mono" type="number" value="65">
                </div>
                <div class="field">
                  <label for="bt-sl">Stop-Loss (Pts, 0=Off)</label>
                  <input id="bt-sl" class="input mono" type="number" value="45">
                </div>
                <div class="field">
                  <label for="bt-tp">Target (Pts, 0=Off)</label>
                  <input id="bt-tp" class="input mono" type="number" value="90">
                </div>
              </div>

              <div class="field">
                <label for="bt-capital">Starting Capital (₹)</label>
                <input id="bt-capital" class="input mono" type="number" value="500000">
              </div>
              <div class="field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                  <input id="bt-charges" type="checkbox" checked style="width:16px;height:16px;accent-color:var(--accent);">
                  <span>Deduct Realistic 2026 Brokerage, STT &amp; Slippage</span>
                </label>
              </div>
            </div>

            <div id="bt-day-breakdown-wrap" style="display:none;margin-top:14px;">
              <h3 style="margin:0 0 6px;font-size:13.5px;font-weight:800;">Day-of-Week Breakdown (Mon–Fri)</h3>
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr><th>Day</th><th class="num">Sess</th><th class="num">Win%</th><th class="num">Net P&amp;L</th><th class="num">Avg/Day</th></tr>
                  </thead>
                  <tbody id="bt-day-breakdown-body"></tbody>
                </table>
              </div>
            </div>

            <div style="margin-top:14px;">
              <h3 style="margin:0 0 6px;font-size:13.5px;font-weight:800;">Monthly Breakup &amp; ROI%</h3>
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr><th>Month</th><th class="num">Sess</th><th class="num">Win%</th><th class="num">Net P&amp;L</th><th class="num">ROI%</th></tr>
                  </thead>
                  <tbody id="bt-monthly-body"></tbody>
                </table>
              </div>
            </div>
          </div>

          <div>
            <div class="kpi-grid five">
              <div class="kpi-box"><span class="kpi-label">Net P&amp;L</span><span id="bt-kpi-pnl" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Win Rate</span><span id="bt-kpi-win" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Profit Factor</span><span id="bt-kpi-pf" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Max Drawdown</span><span id="bt-kpi-dd" class="kpi-val" style="font-size:13px;">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Expectancy</span><span id="bt-kpi-exp" class="kpi-val">—</span></div>
            </div>
            <div class="kpi-grid five" style="margin-top:8px;">
              <div class="kpi-box"><span class="kpi-label">ROI on Margin</span><span id="bt-kpi-roi" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Return / MDD</span><span id="bt-kpi-calmar" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Max Streak</span><span id="bt-kpi-streak" class="kpi-val" style="font-size:13px;">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Best / Worst Day</span><span id="bt-kpi-bestworst" class="kpi-val" style="font-size:12px;">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Avg Win / Loss</span><span id="bt-kpi-avg" class="kpi-val" style="font-size:12px;">—</span></div>
            </div>
            <div id="bt-vix-summary" class="insight-card mono" style="margin-top:10px;margin-bottom:0;font-size:11.5px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
              <span>Active DB: Heston VIX–Spot Series</span>
              <span>India VIX: —</span>
            </div>
            <div class="chart-wrap">
              <div id="bt-candle-chart" class="chart-box"></div>
            </div>
            <div class="chart-wrap" style="margin-top:10px;">
              <div id="bt-equity-chart" class="chart-box compact"></div>
            </div>
            <div class="chart-wrap" style="margin-top:10px;">
              <div id="bt-dd-chart" class="chart-box compact"></div>
            </div>
            <div class="chart-wrap" style="margin-top:10px;">
              <div id="bt-vix-chart" class="chart-box compact" style="height:125px;"></div>
            </div>
            <div id="bt-compare-panel" class="compare-panel" style="display:none;">
              <div style="font-size:12.5px;font-weight:800;color:var(--accent);margin-bottom:6px;">Side-by-Side Strategy Variant Compare (Variant A vs Current Run B)</div>
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr><th>Metric</th><th class="num">Variant A</th><th class="num">Current (B)</th><th class="num">Diff (B−A)</th></tr>
                  </thead>
                  <tbody id="bt-compare-body"></tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div class="table-wrap" style="margin-top:16px;">
          <table class="data-table">
            <thead>
              <tr><th>#</th><th>Side</th><th>Session / Entry</th><th class="num">Entry</th><th class="num">Exit</th><th>Strikes / Reason</th><th class="num">Charges</th><th class="num">Net P&amp;L</th></tr>
            </thead>
            <tbody id="bt-ledger-body"></tbody>
          </table>
        </div>
      </section>

      <!-- MODULE 3: BAR-REPLAY PAPER TRADER -->
      <section class="module-panel" data-module-panel="paper" id="panel-paper">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Candle-by-Candle Market Replay &amp; Paper Trading Desk</h2>
            <p class="panel-desc">Practice price action after market hours or on weekends with virtual ₹5,00,000, auto SL/Target triggers, and persistent history.</p>
          </div>
          <div id="pp-bar-readout" class="status-chip mono">Bar 61</div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-box"><span class="kpi-label">Paper Account Equity</span><span id="pp-kpi-capital" class="kpi-val">₹5,00,000</span></div>
          <div class="kpi-box"><span class="kpi-label">Realized P&amp;L</span><span id="pp-kpi-realized" class="kpi-val">₹0</span></div>
          <div class="kpi-box"><span class="kpi-label">Live MTM</span><span id="pp-kpi-mtm" class="kpi-val">₹0</span></div>
          <div class="kpi-box"><span class="kpi-label">Open Position</span><span id="pp-kpi-pos" class="kpi-val" style="font-size:13.5px;">FLAT</span></div>
        </div>

        <div class="split-grid">
          <div class="well">
            <div class="controls-grid">
              <div class="field full">
                <label for="pp-dataset">Market Replay Feed</label>
                <select id="pp-dataset" class="select">
                  <option value="NIFTY_5M">NIFTY 50 — 5-Min Sessions</option>
                  <option value="BANKNIFTY_5M">BANK NIFTY — 5-Min Sessions</option>
                  <option value="NIFTY_DAILY">NIFTY 50 — Daily Swing</option>
                </select>
              </div>
              <div class="field">
                <label for="pp-qty">Order Qty</label>
                <input id="pp-qty" class="input mono" type="number" value="65">
              </div>
              <div class="field">
                <label for="pp-sl">Auto SL (Pts, 0=None)</label>
                <input id="pp-sl" class="input mono" type="number" value="35">
              </div>
              <div class="field full">
                <label for="pp-tp">Auto Target (Pts, 0=None)</label>
                <input id="pp-tp" class="input mono" type="number" value="70">
              </div>
            </div>

            <div class="btn-row">
              <button id="pp-buy-btn" type="button" class="btn btn-bull">Buy / Long</button>
              <button id="pp-sell-btn" type="button" class="btn btn-bear">Sell / Short</button>
              <button id="pp-flat-btn" type="button" class="btn btn-secondary" disabled>Exit Position</button>
            </div>

            <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;">

            <div class="field">
              <label for="pp-slider">Replay Timeline Scrub</label>
              <input id="pp-slider" type="range" min="10" max="449" value="60">
            </div>

            <div class="btn-row">
              <button id="pp-step-btn" type="button" class="btn btn-primary">+1 Candle</button>
              <button id="pp-step5-btn" type="button" class="btn btn-secondary">+5 Candles</button>
              <button id="pp-play-btn" type="button" class="btn btn-secondary">Play Replay</button>
              <button id="pp-reset-btn" type="button" class="btn btn-secondary">Reset</button>
            </div>
          </div>

          <div>
            <div class="chart-wrap">
              <div id="pp-candle-chart" class="chart-box"></div>
            </div>
            <div class="table-wrap" style="margin-top:12px;">
              <table class="data-table">
                <thead>
                  <tr><th>Side</th><th>Qty</th><th class="num">Entry</th><th class="num">Exit</th><th>Reason</th><th class="num">Net P&amp;L</th></tr>
                </thead>
                <tbody id="pp-log-body"></tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <!-- MODULE 4: CSV TRADEBOOK JOURNAL -->
      <section class="module-panel" data-module-panel="journal" id="panel-journal">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Automated CSV / JSON / PDF Tradebook Journal &amp; Mistake Detector</h2>
            <p class="panel-desc">Upload Zerodha/Dhan CSV, Tradebook JSON, or Broker Contract Note PDF from your computer to uncover leaks and export backups locally.</p>
          </div>
          <div class="btn-row" style="margin:0;">
            <button id="jrn-sample-btn" type="button" class="btn btn-secondary btn-sm">Reload Sample</button>
            <button id="jrn-download-sample-btn" type="button" class="btn btn-secondary btn-sm">Download Sample CSV</button>
            <button id="jrn-export-json-btn" type="button" class="btn btn-secondary btn-sm">Export Journal JSON</button>
          </div>
        </div>

        <div class="split-grid">
          <div class="well">
            <div class="dropzone">
              <input id="jrn-csv-input" type="file" accept=".csv,.json,.pdf,.txt,text/csv,application/pdf" aria-label="Upload broker tradebook CSV, JSON, or Contract Note PDF">
              <strong style="display:block;margin-bottom:4px;">Drop Broker CSV, JSON, or Contract Note PDF Here</strong>
              <span style="font-size:12.5px;color:var(--ink-muted);">Supports Zerodha/Dhan tradebook CSV, Trade JSON, or Broker PDF Contract Notes — 100% browser-only.</span>
            </div>
            <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap;">
              <input id="jrn-pdf-password" class="input" type="password" placeholder="Contract Note PDF Password (e.g. PAN)" style="max-width:250px;font-size:12px;">
              <span id="jrn-file-status" class="mono" style="font-size:11.5px;color:var(--ink-secondary);">Loaded built-in sample tradebook.</span>
            </div>

            <h3 style="margin:16px 0 6px;font-size:14px;font-weight:800;">Behavioral Mistake Diagnostics</h3>
            <div id="jrn-insights" class="insight-list"></div>
          </div>

          <div>
            <div class="kpi-grid">
              <div class="kpi-box"><span class="kpi-label">Net P&amp;L</span><span id="jrn-kpi-pnl" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Win Rate</span><span id="jrn-kpi-win" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Expectancy</span><span id="jrn-kpi-exp" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Best Day</span><span id="jrn-kpi-bestday" class="kpi-val" style="font-size:13px;">—</span></div>
            </div>
            <div class="chart-wrap">
              <div id="jrn-equity-chart" class="chart-box compact"></div>
            </div>
            <h3 style="margin:14px 0 8px;font-size:14px;font-weight:800;">Daily P&amp;L Calendar Heatmap</h3>
            <div id="jrn-calendar" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:8px;"></div>
          </div>
        </div>
      </section>

      <!-- MODULE 5: 2026 CHARGES & RISK SIZER -->
      <section class="module-panel" data-module-panel="risk" id="panel-risk">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Post-April 2026 F&amp;O Charges, STT &amp; Risk Kill-Switch Sizer</h2>
            <p class="panel-desc">Updated for Finance Act 2026 STT rates (Options 0.15%, Futures 0.05%) and exact December 2026 index lot sizes.</p>
          </div>
        </div>

        <div class="split-grid equal">
          <div class="well">
            <h3 style="margin:0 0 10px;font-size:15px;font-weight:800;">Brokerage, STT &amp; Breakeven Calculator</h3>
            <div class="controls-grid">
              <div class="field full">
                <label for="rk-segment">Segment</label>
                <select id="rk-segment" class="select">
                  <option value="options">F&amp;O Options (0.15% Sell STT • Budget 2026)</option>
                  <option value="futures">F&amp;O Futures (0.05% Sell STT • Budget 2026)</option>
                  <option value="intraday">Equity Intraday (0.025% Sell STT)</option>
                  <option value="delivery">Equity Delivery (0.1% Buy+Sell STT)</option>
                </select>
              </div>
              <div class="field">
                <label for="rk-buy">Buy Price (₹)</label>
                <input id="rk-buy" class="input mono" type="number" step="0.05" value="120">
              </div>
              <div class="field">
                <label for="rk-sell">Sell Price (₹)</label>
                <input id="rk-sell" class="input mono" type="number" step="0.05" value="145">
              </div>
              <div class="field">
                <label for="rk-qty">Quantity (e.g. 65 = 1 Nifty Lot)</label>
                <input id="rk-qty" class="input mono" type="number" value="65">
              </div>
              <div class="field">
                <label for="rk-brok">Brokerage / Executed Order (₹)</label>
                <input id="rk-brok" class="input mono" type="number" value="20">
              </div>
            </div>

            <div class="kpi-grid" style="margin-top:14px;">
              <div class="kpi-box"><span class="kpi-label">Gross P&amp;L</span><span id="rk-gross" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Total Tax/Charges</span><span id="rk-charges" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Net Profit</span><span id="rk-net" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Breakeven Move</span><span id="rk-be" class="kpi-val">—</span></div>
            </div>

            <div class="table-wrap">
              <table class="data-table">
                <tbody id="rk-breakdown-body"></tbody>
              </table>
            </div>
          </div>

          <div class="well">
            <h3 style="margin:0 0 10px;font-size:15px;font-weight:800;">Position Sizer &amp; MTM Kill-Switch Planner</h3>
            <div class="controls-grid">
              <div class="field">
                <label for="ps-capital">Trading Capital (₹)</label>
                <input id="ps-capital" class="input mono" type="number" value="500000">
              </div>
              <div class="field">
                <label for="ps-index">Index Lot Reference</label>
                <select id="ps-index" class="select">
                  <option value="NIFTY">NIFTY (65/lot)</option>
                  <option value="BANKNIFTY">BANKNIFTY (30/lot)</option>
                  <option value="FINNIFTY">FINNIFTY (60/lot)</option>
                  <option value="SENSEX_DEC">SENSEX Dec 2026 (20/lot)</option>
                  <option value="SENSEX_JAN27">SENSEX Jan 2027+ (25/lot)</option>
                </select>
              </div>
              <div class="field">
                <label for="ps-risk-pct">Max Risk Per Trade (%)</label>
                <input id="ps-risk-pct" class="input mono" type="number" step="0.25" value="1">
              </div>
              <div class="field">
                <label for="ps-daily-pct">Daily Max Loss Kill-Switch (%)</label>
                <input id="ps-daily-pct" class="input mono" type="number" step="0.5" value="2.5">
              </div>
              <div class="field full">
                <label for="ps-sl-pts">Stop-Loss Distance (Points)</label>
                <input id="ps-sl-pts" class="input mono" type="number" value="25">
              </div>
            </div>

            <div class="kpi-grid" style="margin-top:14px;">
              <div class="kpi-box"><span class="kpi-label">Risk / Trade</span><span id="ps-max-trade-loss" class="kpi-val">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Max Safe Size</span><span id="ps-max-lots" class="kpi-val" style="font-size:13.5px;">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Daily Kill-Switch</span><span id="ps-kill-switch" class="kpi-val val-bear">—</span></div>
              <div class="kpi-box"><span class="kpi-label">Max Losses/Day</span><span id="ps-max-trades" class="kpi-val" style="font-size:13.5px;">—</span></div>
            </div>

            <div class="insight-card is-warn" style="margin-top:12px;">
              <strong>Phase-2 Automation Ready:</strong> Ready to plug into your own Zerodha / Dhan / Upstox / Fyers API via a Static-IP Python FastAPI Bridge compliant with SEBI's April 1, 2026 Retail Algo guidelines.
              <a href="broker-bridge/index.html" style="text-decoration:underline;font-weight:700;color:var(--accent);">View Broker WebSocket Blueprint →</a>
            </div>
          </div>
        </div>
      </section>

      <!-- MODULE 6: LIVE TRADE SOCKET & BROKER API TERMINAL -->
      <section class="module-panel" data-module-panel="broker" id="panel-broker">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Trade Socket WebSocket, Encrypted API Vault &amp; 1-Click Order Terminal</h2>
            <p class="panel-desc">Stream live ticks over WebSocket, store your Zerodha/Dhan/Upstox/FYERS API in encrypted server vault, punch 1-click baskets, and enforce daily MTM Kill-Switch.</p>
          </div>
          <div id="br-ws-badge" class="status-chip mono">CONNECTING...</div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-box"><span class="kpi-label">Execution Mode</span><span id="br-kpi-mode" class="kpi-val">SANDBOX (SAFE)</span></div>
          <div class="kpi-box"><span class="kpi-label">Realized P&amp;L</span><span id="br-kpi-realized" class="kpi-val">₹0</span></div>
          <div class="kpi-box"><span class="kpi-label">Live Open MTM</span><span id="br-kpi-mtm" class="kpi-val">₹0</span></div>
          <div class="kpi-box"><span class="kpi-label">Daily Risk Guard</span><span id="br-kpi-kill" class="kpi-val val-bull">ARMED</span></div>
        </div>

        <div id="br-msg-banner" class="insight-card" style="display:none;margin-bottom:14px;"></div>

        <div class="split-grid">
          <div class="well">
            <h3 style="margin:0 0 8px;font-size:14.5px;font-weight:800;">1. Trade Socket &amp; Encrypted Broker API Vault</h3>
            <div class="controls-grid">
              <div class="field full">
                <label for="br-server-url">FastAPI Trade Socket URL (Local or Static-IP VPS)</label>
                <input id="br-server-url" class="input mono" type="text" value="http://127.0.0.1:8000">
              </div>
            </div>
            <div class="btn-row" style="margin-top:8px;margin-bottom:12px;">
              <button id="br-connect-btn" type="button" class="btn btn-primary btn-sm">Connect Trade Socket</button>
              <button id="br-local-sim-btn" type="button" class="btn btn-secondary btn-sm">Use In-Browser Sandbox WS</button>
            </div>

            <div class="controls-grid">
              <div class="field">
                <label for="br-broker">Broker Adapter</label>
                <select id="br-broker" class="select">
                  <option value="SANDBOX">SANDBOX (Simulated Live Ticks)</option>
                  <option value="ZERODHA">Zerodha Kite Connect v3</option>
                  <option value="DHAN">DhanHQ v2 API</option>
                  <option value="UPSTOX">Upstox API v2 / v3</option>
                  <option value="FYERS">FYERS API v3</option>
                </select>
              </div>
              <div class="field">
                <label for="br-client-id">Client ID / User ID</label>
                <input id="br-client-id" class="input mono" type="text" placeholder="e.g. AB1234">
              </div>
              <div class="field">
                <label for="br-api-key">API Key / App ID</label>
                <input id="br-api-key" class="input mono" type="text" placeholder="API Key">
              </div>
              <div class="field">
                <label for="br-api-secret">API Secret (Encrypted at rest)</label>
                <input id="br-api-secret" class="input mono" type="password" placeholder="••••••••">
              </div>
              <div class="field">
                <label for="br-access-token">Daily Access Token</label>
                <input id="br-access-token" class="input mono" type="password" placeholder="••••••••">
              </div>
              <div class="field">
                <label for="br-static-ip">Whitelisted Static IP Note</label>
                <input id="br-static-ip" class="input mono" type="text" placeholder="SEBI 2026 Static IP">
              </div>
              <div class="field full">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                  <input id="br-verify-live" type="checkbox" style="width:15px;height:15px;accent-color:var(--accent);">
                  <span>Verify token live against broker profile API on save</span>
                </label>
              </div>
            </div>

            <div class="btn-row">
              <button id="br-save-api-btn" type="button" class="btn btn-primary btn-sm">Save &amp; Encrypt API</button>
              <button id="br-wipe-api-btn" type="button" class="btn btn-secondary btn-sm">Disconnect / Wipe Vault</button>
            </div>
            <div id="br-vault-status" class="mono" style="margin-top:8px;font-size:12px;color:var(--ink-secondary);">Active Mode: SANDBOX</div>

            <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;">

            <h3 style="margin:0 0 8px;font-size:14.5px;font-weight:800;">2. Easy Order Punching &amp; Daily Risk Guard</h3>
            <div class="controls-grid three">
              <div class="field" style="grid-column:span 2;">
                <label for="br-order-sym">Contract / Symbol</label>
                <input id="br-order-sym" class="input mono" type="text" value="NIFTY 25500 CE">
              </div>
              <div class="field">
                <label for="br-order-qty">Qty</label>
                <input id="br-order-qty" class="input mono" type="number" value="65">
              </div>
              <div class="field">
                <label for="br-order-type">Order Type</label>
                <select id="br-order-type" class="select">
                  <option value="MARKET">MARKET</option>
                  <option value="LIMIT">LIMIT</option>
                </select>
              </div>
              <div class="field">
                <label for="br-order-price">Limit Price</label>
                <input id="br-order-price" class="input mono" type="number" step="0.05" value="0">
              </div>
              <div class="field">
                <label for="br-order-sl">Auto SL (Pts)</label>
                <input id="br-order-sl" class="input mono" type="number" value="15">
              </div>
              <div class="field">
                <label for="br-order-tp">Auto TP (Pts)</label>
                <input id="br-order-tp" class="input mono" type="number" value="30">
              </div>
              <div class="field">
                <label for="br-max-loss">Max Loss (₹)</label>
                <input id="br-max-loss" class="input mono" type="number" value="5000">
              </div>
              <div class="field">
                <label for="br-profit-lock">Profit Lock (₹)</label>
                <input id="br-profit-lock" class="input mono" type="number" value="10000">
              </div>
            </div>

            <div style="margin-top:10px;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px;font-weight:700;color:var(--bear);">
                <input id="br-arm-live" type="checkbox" style="width:16px;height:16px;accent-color:var(--bear);">
                <span>ARM LIVE BROKER ORDERS (Leave unchecked for Sandbox Dry-Run)</span>
              </label>
            </div>

            <div class="btn-row">
              <button id="br-buy-btn" type="button" class="btn btn-bull btn-sm">1-Click BUY</button>
              <button id="br-sell-btn" type="button" class="btn btn-bear btn-sm">1-Click SELL</button>
              <button id="br-straddle-btn" type="button" class="btn btn-primary btn-sm">Sell ATM Straddle</button>
              <button id="br-sl-cost-btn" type="button" class="btn btn-secondary btn-sm">SL to Cost</button>
              <button id="br-panic-btn" type="button" class="btn btn-bear btn-sm">Square-Off All</button>
            </div>
            <div class="btn-row">
              <button id="br-save-risk-btn" type="button" class="btn btn-secondary btn-sm">Save Kill-Switch Limits</button>
              <button id="br-unlock-btn" type="button" class="btn btn-secondary btn-sm">Unlock Kill-Switch</button>
            </div>

            <hr style="border:none;border-top:1px solid var(--border);margin:14px 0;">

            <div class="algo-rule-box" style="margin-top:0;">
              <div style="font-size:13.5px;font-weight:800;color:var(--ink);margin-bottom:6px;">3. TradingView / Chartink Webhook Signal Receiver</div>
              <div class="controls-grid">
                <div class="field full">
                  <label for="br-tv-url">Webhook POST Endpoint</label>
                  <input id="br-tv-url" class="input mono" type="text" readonly value="/api/webhook/tradingview">
                </div>
                <div class="field full">
                  <label for="br-tv-secret">Webhook Secret Token</label>
                  <input id="br-tv-secret" class="input mono" type="text" value="TRADESIM-LOCAL-WEBHOOK">
                </div>
                <div class="field full">
                  <label for="br-tv-payload">Alert JSON Payload (BUY / SELL / EXIT)</label>
                  <textarea id="br-tv-payload" class="input mono" rows="3" style="resize:vertical;">{"symbol":"NIFTY 25500 CE","action":"BUY","qty":65,"sl_points":15,"tp_points":30,"tag":"TV-Breakout"}</textarea>
                </div>
              </div>
              <div class="btn-row" style="margin-top:8px;">
                <button id="br-tv-test-btn" type="button" class="btn btn-primary btn-sm">Fire Test Webhook Alert</button>
              </div>
            </div>
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
              <h3 style="margin:0;font-size:14.5px;font-weight:800;">Live WebSocket Market Feed (Click row to select)</h3>
              <div style="display:flex;gap:6px;">
                <input id="br-add-sym" class="input mono" type="text" placeholder="Add symbol (e.g. RELIANCE)" style="width:185px;padding:5px 8px;font-size:12px;">
                <button id="br-add-sym-btn" type="button" class="btn btn-secondary btn-sm">+ Subscribe</button>
              </div>
            </div>
            <div class="table-wrap" style="max-height:200px;">
              <table class="data-table">
                <thead>
                  <tr><th>Symbol</th><th class="num">LTP</th><th class="num">Chg %</th><th class="num">Bid / Ask</th><th class="num">Volume</th></tr>
                </thead>
                <tbody id="br-ticks-body"></tbody>
              </table>
            </div>

            <h3 style="margin:14px 0 6px;font-size:14.5px;font-weight:800;">Deployed Options Algo Bots (Paper / Live WS)</h3>
            <div class="table-wrap" style="max-height:170px;">
              <table class="data-table">
                <thead>
                  <tr><th>Strategy</th><th>Mode</th><th>Status</th><th class="num">Net MTM</th><th>Control</th></tr>
                </thead>
                <tbody id="br-algo-body"></tbody>
              </table>
            </div>

            <h3 style="margin:14px 0 6px;font-size:14.5px;font-weight:800;">Open Socket Positions</h3>
            <div class="table-wrap" style="max-height:170px;">
              <table class="data-table">
                <thead>
                  <tr><th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Avg</th><th class="num">LTP</th><th class="num">SL</th><th class="num">MTM</th></tr>
                </thead>
                <tbody id="br-pos-body"></tbody>
              </table>
            </div>

            <h3 style="margin:14px 0 6px;font-size:14.5px;font-weight:800;">Order Audit Log (SQLite Persisted)</h3>
            <div class="table-wrap" style="max-height:190px;">
              <table class="data-table">
                <thead>
                  <tr><th>Time</th><th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Fill</th><th>Mode</th></tr>
                </thead>
                <tbody id="br-orders-body"></tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  `;

  return renderLayout({
    basePath: './',
    title: 'TradeSim Studio — Options Payoff, Strategy Backtester, Paper Replay, Trade Journal & Live Socket',
    description: 'World-class browser trading workstation: Black-Scholes Options Payoff & POP%, Multi-Strategy Backtester, Bar-Replay Paper Trading, CSV Mistake Detector, 2026 F&O Charges & Live Broker Trade Socket.',
    canonicalPath: '/',
    activeNav: 'terminal',
    bodyContent: body
  });
}

function buildInfoPage({ slug, title, description, activeNav, bodyHtml }) {
  return renderLayout({
    basePath: '../',
    title: `${title} — TradeSim Studio`,
    description,
    canonicalPath: `/${slug}/`,
    activeNav,
    bodyContent: `
      <section class="page-hero">
        <h1 class="hero-title">${esc(title)}</h1>
        <p class="hero-subtitle">${esc(description)}</p>
      </section>
      <div class="info-card">
        ${bodyHtml}
      </div>
    `
  });
}

function buildSite() {
  fs.rmSync(DIST, { recursive: true, force: true });
  ensureDir(DIST);

  copyFile(path.join(ROOT, 'src/styles/main.css'), path.join(DIST, 'assets/main.css'));
  for (const jsFile of ['core.js', 'market-archive.js', 'options-sim.js', 'backtester.js', 'paper-trader.js', 'journal.js', 'risk-calc.js', 'broker-terminal.js', 'feedback-widget.js']) {
    copyFile(path.join(ROOT, 'src/js', jsFile), path.join(DIST, 'assets/js', jsFile));
  }
  const dbSrcDir = path.join(ROOT, 'src/data/db');
  if (fs.existsSync(dbSrcDir)) {
    for (const f of fs.readdirSync(dbSrcDir)) {
      if (f.endsWith('.json')) {
        copyFile(path.join(dbSrcDir, f), path.join(DIST, 'data/db', f));
      }
    }
  }
  if (fs.existsSync(path.join(ROOT, 'src/vendor'))) {
    fs.cpSync(path.join(ROOT, 'src/vendor'), path.join(DIST, 'assets/vendor'), { recursive: true });
  }
  copyFile(
    path.join(ROOT, 'node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js'),
    path.join(DIST, 'assets/vendor/lightweight-charts.standalone.production.js')
  );

  fs.writeFileSync(path.join(DIST, 'index.html'), buildTerminalPage());

  const pages = [
    {
      slug: 'broker-bridge',
      activeNav: 'bridge',
      title: 'Trade Socket, Database Architecture & Live Deployment Blueprint',
      description: 'Production database design (SQLite → PostgreSQL + TimescaleDB + Redis), SEBI April 2026 Static-IP bridge, and user growth roadmap.',
      bodyHtml: `
        <h2>1. Encrypted Trade Socket &amp; BYO Broker Bridge</h2>
        <p>Included inside <code>backend/server.py</code> (FastAPI + WebSocket + Fernet Encrypted Vault). Supports Zerodha Kite v3, DhanHQ v2, Upstox v2/v3, FYERS v3, plus a zero-risk Sandbox WebSocket mode. Under SEBI's April 1, 2026 rules, live orders must originate from your whitelisted <strong>Static IP</strong> with daily broker 2FA login.</p>
        <h2>2. Production Database Architecture</h2>
        <ul>
          <li><strong>Users, Broker Vault &amp; Orders (PostgreSQL):</strong> Stores accounts, Razorpay subscriptions, Fernet/KMS-encrypted daily tokens, and immutable order audit trails (currently backed by <code>backend/tradesim.db</code> SQLite for local testing).</li>
          <li><strong>Historical OHLCV &amp; Options Chain (TimescaleDB / Parquet):</strong> Compressed 1-min and 5-min index/option candles for fast multi-year backtesting without bogging down transactional tables.</li>
          <li><strong>Live WebSocket Ticks &amp; MTM Kill-Switch (Redis):</strong> Sub-millisecond in-memory LTP cache, open position MTM state, and daily max-loss kill-switch locks.</li>
        </ul>
        <h2>3. Live Hosting &amp; Compliant User Growth</h2>
        <ul>
          <li><strong>Frontend:</strong> Cloudflare Pages (<code>trade.yourdomain.in</code>, ₹0 unlimited bandwidth).</li>
          <li><strong>Trade Socket Backend:</strong> Static-IP VPS (e.g. DigitalOcean/Hetzner/AWS Lightsail ₹500–₹1,000/mo) with Nginx TLS <code>wss://</code> reverse proxy.</li>
          <li><strong>User Acquisition &amp; Ads:</strong> Publish free SEO tools (Options Payoff, 2026 STT Calculator, CSV Journal) + YouTube backtest/journal walkthroughs; for paid Google/Meta ads, clearly position as <em>Educational Simulation &amp; Analytics Software</em> (never stock tips) to comply with SEBI &amp; ad platform financial verification rules.</li>
        </ul>
      `
    },
    {
      slug: 'about',
      activeNav: 'about',
      title: 'About TradeSim Studio',
      description: 'Zero-paywall options simulation, algorithmic backtesting, and trader psychology diagnostics built for retail discipline.',
      bodyHtml: `
        <h2>Built to Compete with Paid Trading Suites</h2>
        <p>Retail traders often pay multiple subscriptions across separate tools for payoff charts, historical backtesting, bar replay, and CSV trade journaling. TradeSim Studio unifies all five workflows into a fast, transparent, browser-first desk.</p>
      `
    },
    {
      slug: 'privacy',
      activeNav: 'privacy',
      title: 'Privacy Policy',
      description: 'Your broker CSV tradebooks and paper trading data never leave your browser in Phase 1.',
      bodyHtml: `
        <h2>Zero Server Storage for Tradebooks</h2>
        <p>All CSV tradebook files, OHLCV datasets, and strategy simulations execute locally inside browser JavaScript memory. Paper trading balances persist only in your own browser <code>localStorage</code>.</p>
      `
    },
    {
      slug: 'disclaimer',
      activeNav: 'disclaimer',
      title: 'SEBI & Financial Risk Disclaimer',
      description: 'Educational simulation software notice — no stock tips, investment advice, or guaranteed returns.',
      bodyHtml: `
        <h2>Important Disclosure</h2>
        <p>TradeSim Studio is strictly an educational financial calculator, backtesting, and simulation software platform. We are <strong>not</strong> a SEBI-registered Investment Adviser or Research Analyst, and nothing in this application constitutes buy/sell recommendations. Derivatives (F&amp;O) trading carries substantial risk of capital loss. Always verify exact live lot sizes, margins, and statutory taxes directly with your SEBI-registered broker before placing live market orders.</p>
      `
    }
  ];

  for (const p of pages) {
    ensureDir(path.join(DIST, p.slug));
    fs.writeFileSync(path.join(DIST, p.slug, 'index.html'), buildInfoPage(p));
  }

  const today = new Date().toISOString().slice(0, 10);
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${BASE_URL}/</loc><lastmod>${today}</lastmod><priority>1.0</priority></url>
  <url><loc>${BASE_URL}/broker-bridge/</loc><lastmod>${today}</lastmod><priority>0.8</priority></url>
  <url><loc>${BASE_URL}/about/</loc><lastmod>${today}</lastmod><priority>0.5</priority></url>
  <url><loc>${BASE_URL}/privacy/</loc><lastmod>${today}</lastmod><priority>0.5</priority></url>
  <url><loc>${BASE_URL}/disclaimer/</loc><lastmod>${today}</lastmod><priority>0.5</priority></url>
</urlset>
`;
  fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sitemap);
  fs.writeFileSync(path.join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${BASE_URL}/sitemap.xml\n`);

  console.log(`Built TradeSim Studio (5 HTML pages + assets) into ${DIST}`);
}

buildSite();
