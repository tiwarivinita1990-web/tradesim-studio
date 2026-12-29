(function (TS) {
  TS.initBrokerTerminal = function () {
    const root = document.getElementById('panel-broker');
    if (!root) return;

    const bridgeUrlIn = document.getElementById('br-server-url');
    const connectBtn = document.getElementById('br-connect-btn');
    const localSimBtn = document.getElementById('br-local-sim-btn');
    const wsBadge = document.getElementById('br-ws-badge');

    // Same-origin on local dev server (dev-server proxies /api & /ws -> :8000 cleanly without CORS/port issues)
    if (bridgeUrlIn && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      bridgeUrlIn.value = window.location.origin;
    }

    // Vault inputs
    const brokerSel = document.getElementById('br-broker');
    const clientIdIn = document.getElementById('br-client-id');
    const apiKeyIn = document.getElementById('br-api-key');
    const apiSecretIn = document.getElementById('br-api-secret');
    const tokenIn = document.getElementById('br-access-token');
    const ipNoteIn = document.getElementById('br-static-ip');
    const verifyCheck = document.getElementById('br-verify-live');
    const saveApiBtn = document.getElementById('br-save-api-btn');
    const wipeApiBtn = document.getElementById('br-wipe-api-btn');
    const vaultStatusEl = document.getElementById('br-vault-status');
    const armCheck = document.getElementById('br-arm-live');

    // Order ticket
    const symIn = document.getElementById('br-order-sym');
    const qtyIn = document.getElementById('br-order-qty');
    const typeSel = document.getElementById('br-order-type');
    const priceIn = document.getElementById('br-order-price');
    const slIn = document.getElementById('br-order-sl');
    const tpIn = document.getElementById('br-order-tp');
    const buyBtn = document.getElementById('br-buy-btn');
    const sellBtn = document.getElementById('br-sell-btn');
    const straddleBtn = document.getElementById('br-straddle-btn');
    const slCostBtn = document.getElementById('br-sl-cost-btn');
    const panicBtn = document.getElementById('br-panic-btn');
    const addSymIn = document.getElementById('br-add-sym');
    const addSymBtn = document.getElementById('br-add-sym-btn');

    // Risk Guard
    const maxLossIn = document.getElementById('br-max-loss');
    const profitLockIn = document.getElementById('br-profit-lock');
    const saveRiskBtn = document.getElementById('br-save-risk-btn');
    const unlockBtn = document.getElementById('br-unlock-btn');

    // Live displays
    const kpiMode = document.getElementById('br-kpi-mode');
    const kpiRealized = document.getElementById('br-kpi-realized');
    const kpiMtm = document.getElementById('br-kpi-mtm');
    const kpiKill = document.getElementById('br-kpi-kill');
    const algoBody = document.getElementById('br-algo-body');
    const ticksBody = document.getElementById('br-ticks-body');
    const posBody = document.getElementById('br-pos-body');
    const ordersBody = document.getElementById('br-orders-body');
    const msgBanner = document.getElementById('br-msg-banner');

    let ws = null;
    let localTimer = null;
    let useLocalFallback = false;

    const fallbackState = {
      ticks: [
        { symbol: 'NIFTY 25500 CE', ltp: 142.5, open: 138.0, bid: 142.35, ask: 142.65, vol: 420500, change_pct: 3.26 },
        { symbol: 'NIFTY 25500 PE', ltp: 128.4, open: 134.0, bid: 128.25, ask: 128.55, vol: 398100, change_pct: -4.18 },
        { symbol: 'NIFTY FUT', ltp: 25532.0, open: 25490.0, bid: 25531.5, ask: 25532.5, vol: 182400, change_pct: 0.16 },
        { symbol: 'BANKNIFTY 54200 CE', ltp: 318.2, open: 305.0, bid: 317.9, ask: 318.5, vol: 215000, change_pct: 4.33 },
        { symbol: 'BANKNIFTY 54200 PE', ltp: 294.6, open: 310.0, bid: 294.3, ask: 294.9, vol: 198400, change_pct: -4.97 }
      ],
      portfolio: {
        broker: 'SANDBOX',
        live_armed: false,
        kill_switch_triggered: false,
        kill_reason: '',
        daily_max_loss: 5000,
        daily_profit_lock: 10000,
        realized_pnl: 0,
        unrealized_mtm: 0,
        total_pnl: 0,
        positions: [],
        orders: [],
        algo_strategies: []
      }
    };

    function showBanner(type, text) {
      msgBanner.className = 'insight-card ' + (type === 'ok' ? 'is-bull' : type === 'warn' ? 'is-warn' : 'is-bear');
      msgBanner.textContent = text;
      msgBanner.style.display = 'block';
    }

    function baseHttp() {
      return (bridgeUrlIn.value || window.location.origin).trim().replace(/\/$/, '');
    }

    function baseWs() {
      const http = baseHttp();
      if (http.startsWith('https://')) return 'wss://' + http.slice(8);
      if (http.startsWith('http://')) return 'ws://' + http.slice(7);
      return 'ws://' + http;
    }

    function renderSnapshot(ticks, portfolio) {
      if (ticks && ticks.length) {
        ticksBody.innerHTML = ticks.map((t) => `
          <tr data-pick-sym="${t.symbol}" style="cursor:pointer;">
            <td><strong>${t.symbol}</strong></td>
            <td class="num">${Number(t.ltp).toFixed(2)}</td>
            <td class="num ${Number(t.change_pct) >= 0 ? 'val-bull' : 'val-bear'}">${Number(t.change_pct) >= 0 ? '+' : ''}${Number(t.change_pct || 0).toFixed(2)}%</td>
            <td class="num">${Number(t.bid).toFixed(2)} / ${Number(t.ask).toFixed(2)}</td>
            <td class="num">${Number(t.vol || 0).toLocaleString('en-IN')}</td>
          </tr>
        `).join('');

        ticksBody.querySelectorAll('[data-pick-sym]').forEach((tr) => {
          tr.addEventListener('click', () => {
            symIn.value = tr.getAttribute('data-pick-sym');
          });
        });
      }

      if (!portfolio) return;
      kpiMode.textContent = portfolio.live_armed ? `${portfolio.broker} ARMED` : `${portfolio.broker} (SAFE)`;
      kpiMode.className = 'kpi-val ' + (portfolio.live_armed ? 'val-bear' : '');
      kpiRealized.textContent = TS.formatSignedINR(portfolio.realized_pnl);
      kpiRealized.className = 'kpi-val ' + (portfolio.realized_pnl >= 0 ? 'val-bull' : 'val-bear');
      kpiMtm.textContent = TS.formatSignedINR(portfolio.unrealized_mtm);
      kpiMtm.className = 'kpi-val ' + (portfolio.unrealized_mtm >= 0 ? 'val-bull' : 'val-bear');
      kpiKill.textContent = portfolio.kill_switch_triggered ? 'LOCKED' : `ARMED (-₹${portfolio.daily_max_loss})`;
      kpiKill.className = 'kpi-val ' + (portfolio.kill_switch_triggered ? 'val-bear' : 'val-bull');
      armCheck.checked = Boolean(portfolio.live_armed);

      if (algoBody) {
        const strats = portfolio.algo_strategies || [];
        algoBody.innerHTML = strats.map((s) => {
          const totalStratPnl = (s.realized_pnl || 0) + (s.live_mtm || 0);
          const statusCls = s.status === 'RUNNING' ? 'buy' : 'sell';
          return `
            <tr>
              <td><strong>${s.name}</strong><div class="mono" style="font-size:11px;color:#64748B;">${s.underlying} • ${s.legs_count || 0} Legs • ${s.entry_time}-${s.exit_time}</div></td>
              <td><span class="badge-tag ${s.mode === 'LIVE' ? 'sell' : 'buy'}">${s.mode}</span></td>
              <td><span class="badge-tag ${statusCls}">${s.status}</span></td>
              <td class="num ${totalStratPnl >= 0 ? 'val-bull' : 'val-bear'}">${TS.formatSignedINR(totalStratPnl)}</td>
              <td>
                <div style="display:flex;gap:4px;">
                  <button type="button" class="btn btn-secondary btn-sm" data-alg-toggle="${s.id}">${s.status === 'RUNNING' ? 'Pause' : 'Resume'}</button>
                  <button type="button" class="btn btn-bear btn-sm" data-alg-exit="${s.id}">Exit</button>
                </div>
              </td>
            </tr>
          `;
        }).join('') || '<tr><td colspan="5" style="text-align:center;color:#64748B;">No deployed Options Algo bots yet. Build one in Tab 1 → Deploy!</td></tr>';

        algoBody.querySelectorAll('[data-alg-toggle]').forEach((btn) => {
          btn.addEventListener('click', () => handleAlgoAction(btn.getAttribute('data-alg-toggle'), 'toggle'));
        });
        algoBody.querySelectorAll('[data-alg-exit]').forEach((btn) => {
          btn.addEventListener('click', () => handleAlgoAction(btn.getAttribute('data-alg-exit'), 'squareoff'));
        });
      }

      posBody.innerHTML = (portfolio.positions || []).map((p) => `
        <tr>
          <td><strong>${p.symbol}</strong></td>
          <td><span class="badge-tag ${p.side === 'BUY' ? 'buy' : 'sell'}">${p.side}</span></td>
          <td class="num">${p.qty}</td>
          <td class="num">${Number(p.avg_price).toFixed(2)}</td>
          <td class="num">${Number(p.ltp).toFixed(2)}</td>
          <td class="num">${p.sl_price ? Number(p.sl_price).toFixed(1) : '—'}</td>
          <td class="num ${p.mtm >= 0 ? 'val-bull' : 'val-bear'}">${TS.formatSignedINR(p.mtm)}</td>
        </tr>
      `).join('') || '<tr><td colspan="7" style="text-align:center;color:#64748B;">No open socket positions.</td></tr>';

      ordersBody.innerHTML = (portfolio.orders || []).map((o) => `
        <tr>
          <td class="mono">${o.time}</td>
          <td><strong>${o.symbol}</strong></td>
          <td><span class="badge-tag ${o.side === 'BUY' ? 'buy' : 'sell'}">${o.side}</span></td>
          <td class="num">${o.qty}</td>
          <td class="num">${Number(o.price).toFixed(2)}</td>
          <td>${o.mode}</td>
        </tr>
      `).join('') || '<tr><td colspan="6" style="text-align:center;color:#64748B;">No orders punched yet.</td></tr>';
    }

    function stopConnections() {
      if (ws) { try { ws.close(); } catch (_) {} ws = null; }
      if (localTimer) { clearInterval(localTimer); localTimer = null; }
    }

    function startBrowserFallbackSocket() {
      stopConnections();
      useLocalFallback = true;
      wsBadge.textContent = 'IN-BROWSER SANDBOX WS';
      wsBadge.style.background = 'var(--warn-soft)';
      wsBadge.style.color = 'var(--warn)';
      showBanner('warn', 'Running In-Browser Sandbox WebSocket (zero setup). To save encrypted Broker API keys and run SQLite Algo Engine, start backend/server.py and click Connect Trade Socket.');

      localTimer = setInterval(() => {
        fallbackState.ticks.forEach((t) => {
          const step = Math.max(0.1, t.ltp * 0.002);
          t.ltp = Math.max(1, Number((t.ltp + (Math.random() - 0.495) * step).toFixed(2)));
          t.bid = Number((t.ltp - 0.15).toFixed(2));
          t.ask = Number((t.ltp + 0.15).toFixed(2));
          t.vol += Math.floor(Math.random() * 1400);
          t.change_pct = Number((((t.ltp - t.open) / t.open) * 100).toFixed(2));
        });
        let mtm = 0;
        const stratMtm = {};
        fallbackState.portfolio.positions.forEach((p) => {
          const tick = fallbackState.ticks.find((t) => t.symbol === p.symbol);
          p.ltp = tick ? tick.ltp : p.avg_price;
          p.mtm = Number(((p.side === 'BUY' ? (p.ltp - p.avg_price) : (p.avg_price - p.ltp)) * p.qty).toFixed(2));
          mtm += p.mtm;
          if (p.strategy_id) {
            stratMtm[p.strategy_id] = (stratMtm[p.strategy_id] || 0) + p.mtm;
          }
        });
        fallbackState.portfolio.algo_strategies.forEach((s) => {
          s.live_mtm = Number((stratMtm[s.id] || 0).toFixed(2));
        });
        fallbackState.portfolio.unrealized_mtm = Number(mtm.toFixed(2));
        renderSnapshot(fallbackState.ticks, fallbackState.portfolio);
      }, 650);
      renderSnapshot(fallbackState.ticks, fallbackState.portfolio);
    }

    async function connectBridgeSocket() {
      stopConnections();
      useLocalFallback = false;
      wsBadge.textContent = 'CONNECTING...';

      try {
        const res = await fetch(`${baseHttp()}/api/broker/status`);
        const info = await res.json();
        updateVaultLabel(info.vault);

        ws = new WebSocket(`${baseWs()}/ws/ticks`);
        ws.onopen = () => {
          wsBadge.textContent = 'LIVE TRADE SOCKET ON';
          wsBadge.style.background = 'var(--bull-soft)';
          wsBadge.style.color = 'var(--bull)';
          showBanner('ok', `Connected to Trade Socket Bridge at ${baseHttp()} (Encrypted Vault + Options Algo Engine + SQLite Persistence active).`);
        };
        ws.onmessage = (ev) => {
          try {
            const data = JSON.parse(ev.data);
            if (data.type === 'tick_snapshot') {
              renderSnapshot(data.ticks, data.portfolio);
            }
          } catch (_) {}
        };
        ws.onerror = () => {
          startBrowserFallbackSocket();
        };
        ws.onclose = () => {
          if (!useLocalFallback) {
            wsBadge.textContent = 'DISCONNECTED';
            wsBadge.style.background = 'var(--surface)';
            wsBadge.style.color = 'var(--ink-secondary)';
          }
        };
      } catch (err) {
        startBrowserFallbackSocket();
      }
    }

    function updateVaultLabel(v) {
      if (!v) return;
      if (v.saved) {
        vaultStatusEl.textContent = `Vault Saved: ${v.broker} ${v.api_key_masked ? '• Key ' + v.api_key_masked : ''} ${v.has_access_token ? '• Token Encrypted' : ''}`;
      } else {
        vaultStatusEl.textContent = `Active Mode: ${v.broker || 'SANDBOX'} (No external keys saved)`;
      }
    }

    async function apiPost(path, body) {
      const r = await fetch(`${baseHttp()}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      });
      const raw = await r.text();
      let data = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch (_) {
        data = { detail: raw ? raw.slice(0, 140) : `HTTP ${r.status}` };
      }
      if (!r.ok) throw new Error(data.detail || `HTTP ${r.status}`);
      return data;
    }

    function fallbackPlaceOrder(order, extra) {
      if (fallbackState.portfolio.kill_switch_triggered) {
        showBanner('error', 'Kill-Switch is locked. Click Unlock Risk Guard first.');
        return;
      }
      let tick = fallbackState.ticks.find((t) => t.symbol === order.symbol);
      if (!tick) {
        const base = order.price > 0 ? order.price : 120;
        tick = { symbol: order.symbol, ltp: base, open: base, bid: base - 0.15, ask: base + 0.15, vol: 32000, change_pct: 0 };
        fallbackState.ticks.push(tick);
      }
      const px = tick.ltp;
      const existing = fallbackState.portfolio.positions.find((p) => p.symbol === order.symbol);
      if (existing && existing.side !== order.side) {
        const closeQty = Math.min(order.qty, existing.qty);
        const pnl = (existing.side === 'BUY' ? (px - existing.avg_price) : (existing.avg_price - px)) * closeQty;
        fallbackState.portfolio.realized_pnl = Number((fallbackState.portfolio.realized_pnl + pnl).toFixed(2));
        existing.qty -= closeQty;
        if (existing.qty <= 0) {
          fallbackState.portfolio.positions = fallbackState.portfolio.positions.filter((p) => p.symbol !== order.symbol);
        }
      } else if (existing) {
        existing.qty += order.qty;
      } else {
        fallbackState.portfolio.positions.push({
          symbol: order.symbol,
          side: order.side,
          qty: order.qty,
          avg_price: px,
          ltp: px,
          sl_price: order.sl_points > 0 ? (order.side === 'BUY' ? px - order.sl_points : px + order.sl_points) : null,
          mtm: 0,
          ...(extra || {})
        });
      }
      fallbackState.portfolio.orders.unshift({
        order_id: 'SIM-' + (1000 + fallbackState.portfolio.orders.length + 1),
        symbol: order.symbol,
        side: order.side,
        qty: order.qty,
        price: px,
        mode: (extra && extra.mode_label) || 'SANDBOX-LOCAL',
        time: new Date().toTimeString().slice(0, 8)
      });
      renderSnapshot(fallbackState.ticks, fallbackState.portfolio);
    }

    async function handleAlgoAction(id, action) {
      if (useLocalFallback) {
        const s = fallbackState.portfolio.algo_strategies.find((x) => x.id === id);
        if (!s) return;
        if (action === 'toggle') {
          s.status = s.status === 'RUNNING' ? 'PAUSED' : 'RUNNING';
        } else if (action === 'squareoff') {
          s.status = 'SQUARED_OFF';
          const legs = fallbackState.portfolio.positions.filter((p) => p.strategy_id === id);
          legs.forEach((p) => fallbackPlaceOrder({ symbol: p.symbol, side: p.side === 'BUY' ? 'SELL' : 'BUY', qty: p.qty }));
        }
        renderSnapshot(fallbackState.ticks, fallbackState.portfolio);
        return;
      }
      try {
        const res = await apiPost(`/api/algo/${id}/${action}`, {});
        renderSnapshot(null, res.portfolio);
      } catch (e) {
        showBanner('error', e.message);
      }
    }

    TS.deployOptionsAlgo = async function (stratPayload) {
      if (!useLocalFallback) {
        try {
          const res = await apiPost('/api/algo/deploy', stratPayload);
          renderSnapshot(null, res.portfolio);
          showBanner('ok', `Options Algo "${res.strategy.name}" deployed (${res.strategy.mode}) with ${res.strategy.legs.length} leg(s).`);
          return;
        } catch (e) {
          showBanner('error', e.message);
          return;
        }
      }

      // Sandbox Fallback execution
      const sid = 'ALG-' + Math.random().toString(36).slice(2, 7).toUpperCase();
      const meta = TS.INDICES[stratPayload.underlying] || TS.INDICES.NIFTY;
      fallbackState.portfolio.algo_strategies.unshift({
        id: sid,
        name: stratPayload.name,
        underlying: stratPayload.underlying,
        mode: 'PAPER',
        status: 'RUNNING',
        entry_time: stratPayload.entry_time,
        exit_time: stratPayload.exit_time,
        legs_count: stratPayload.legs.length,
        realized_pnl: 0,
        live_mtm: 0
      });

      stratPayload.legs.forEach((l) => {
        const resolved = TS.resolveStrikeForLeg(stratPayload.spot, meta.strikeStep, meta.defaultIv, stratPayload.dte || 5, {
          type: l.type,
          strikeMode: l.strike_mode || 'ATM',
          strikeOffset: l.strike_offset || 0,
          pctOffset: l.pct_offset || 0,
          straddleMult: l.straddle_mult || 0,
          targetPremium: l.target_premium || 100,
          targetDelta: l.target_delta || 0.25
        });
        const sym = `${stratPayload.underlying} ${resolved.strike} ${l.type}`;
        const slPts = l.sl_pct > 0 ? resolved.price * (l.sl_pct / 100) : 0;
        fallbackPlaceOrder(
          { symbol: sym, side: l.side, qty: (l.lots || 1) * meta.lotSize, price: resolved.price, sl_points: slPts },
          { strategy_id: sid, mode_label: 'ALGO-SANDBOX' }
        );
      });
      showBanner('ok', `Options Algo "${stratPayload.name}" deployed in In-Browser Sandbox WS across ${stratPayload.legs.length} leg(s).`);
    };

    connectBtn.addEventListener('click', connectBridgeSocket);
    localSimBtn.addEventListener('click', startBrowserFallbackSocket);

    saveApiBtn.addEventListener('click', async () => {
      if (useLocalFallback) {
        showBanner('warn', 'Start the Python FastAPI Bridge (`uvicorn server:app --port 8000`) and click Connect Trade Socket to save encrypted broker keys.');
        return;
      }
      try {
        const res = await apiPost('/api/broker/save', {
          broker: brokerSel.value,
          client_id: clientIdIn.value,
          api_key: apiKeyIn.value,
          api_secret: apiSecretIn.value,
          access_token: tokenIn.value,
          static_ip_note: ipNoteIn.value,
          verify_live: verifyCheck.checked
        });
        updateVaultLabel(res.vault);
        apiSecretIn.value = '';
        tokenIn.value = '';
        const v = res.verification || {};
        showBanner(v.ok ? 'ok' : 'warn', v.ok ? `Encrypted Vault saved (${res.vault.broker}). ${v.profile_name || ''}` : `Saved, but live check returned: ${v.error}`);
      } catch (e) {
        showBanner('error', e.message);
      }
    });

    wipeApiBtn.addEventListener('click', async () => {
      if (useLocalFallback) return;
      try {
        const res = await apiPost('/api/broker/disconnect', {});
        updateVaultLabel(res.vault);
        armCheck.checked = false;
        showBanner('ok', 'Broker API vault wiped cleanly. Switched back to SANDBOX mode.');
      } catch (e) {
        showBanner('error', e.message);
      }
    });

    armCheck.addEventListener('change', async () => {
      if (useLocalFallback) {
        armCheck.checked = false;
        return;
      }
      try {
        const res = await apiPost('/api/trading/arm', { armed: armCheck.checked });
        showBanner(res.live_armed ? 'warn' : 'ok', res.live_armed ? `LIVE BROKER ARMED (${res.broker}). Orders will route to broker REST API!` : 'Live trading disarmed (Safe Sandbox Mode).');
      } catch (e) {
        armCheck.checked = false;
        showBanner('error', e.message);
      }
    });

    async function punchSingle(side) {
      const order = {
        symbol: symIn.value.trim().toUpperCase(),
        side,
        qty: Math.max(1, parseInt(qtyIn.value, 10) || 65),
        order_type: typeSel.value,
        price: parseFloat(priceIn.value) || 0,
        sl_points: parseFloat(slIn.value) || 0,
        tp_points: parseFloat(tpIn.value) || 0
      };
      if (useLocalFallback) {
        fallbackPlaceOrder(order);
        return;
      }
      try {
        const res = await apiPost('/api/orders/place', order);
        renderSnapshot(null, res.portfolio);
        showBanner('ok', `Order ${res.order.order_id} FILLED: ${order.side} ${order.qty} ${order.symbol} @ ${res.order.price} (${res.order.mode})`);
      } catch (e) {
        showBanner('error', e.message);
      }
    }

    buyBtn.addEventListener('click', () => punchSingle('BUY'));
    sellBtn.addEventListener('click', () => punchSingle('SELL'));

    straddleBtn.addEventListener('click', async () => {
      const qty = Math.max(1, parseInt(qtyIn.value, 10) || 65);
      const sl = parseFloat(slIn.value) || 0;
      const basket = [
        { symbol: 'NIFTY 25500 CE', side: 'SELL', qty, order_type: 'MARKET', sl_points: sl, tp_points: 0 },
        { symbol: 'NIFTY 25500 PE', side: 'SELL', qty, order_type: 'MARKET', sl_points: sl, tp_points: 0 }
      ];
      if (useLocalFallback) {
        basket.forEach((b) => fallbackPlaceOrder(b));
        return;
      }
      try {
        const res = await apiPost('/api/orders/basket', { orders: basket });
        renderSnapshot(null, res.portfolio);
        showBanner('ok', `1-Click ATM Straddle Basket filled (${qty} qty CE + PE).`);
      } catch (e) {
        showBanner('error', e.message);
      }
    });

    slCostBtn.addEventListener('click', async () => {
      if (useLocalFallback) {
        fallbackState.portfolio.positions.forEach((p) => { p.sl_price = p.avg_price; });
        renderSnapshot(fallbackState.ticks, fallbackState.portfolio);
        return;
      }
      try {
        const res = await apiPost('/api/orders/sl-to-cost', {});
        renderSnapshot(null, res.portfolio);
        showBanner('ok', `Moved Stop-Loss to entry cost on ${res.updated} open position(s).`);
      } catch (e) {
        showBanner('error', e.message);
      }
    });

    panicBtn.addEventListener('click', async () => {
      if (useLocalFallback) {
        const syms = fallbackState.portfolio.positions.map((p) => ({ symbol: p.symbol, side: p.side === 'BUY' ? 'SELL' : 'BUY', qty: p.qty }));
        syms.forEach((o) => fallbackPlaceOrder(o));
        return;
      }
      try {
        const res = await apiPost('/api/orders/squareoff-all', {});
        renderSnapshot(null, res.portfolio);
        showBanner('warn', `Panic Square-Off executed across ${res.closed.length} position(s).`);
      } catch (e) {
        showBanner('error', e.message);
      }
    });

    saveRiskBtn.addEventListener('click', async () => {
      if (useLocalFallback) {
        fallbackState.portfolio.daily_max_loss = parseFloat(maxLossIn.value) || 5000;
        fallbackState.portfolio.daily_profit_lock = parseFloat(profitLockIn.value) || 10000;
        renderSnapshot(fallbackState.ticks, fallbackState.portfolio);
        return;
      }
      try {
        const res = await apiPost('/api/risk/config', {
          daily_max_loss: parseFloat(maxLossIn.value) || 5000,
          daily_profit_lock: parseFloat(profitLockIn.value) || 10000,
          unlock_kill_switch: false
        });
        renderSnapshot(null, res);
        showBanner('ok', `Risk Guard updated: Max Loss -₹${res.daily_max_loss}, Profit Lock +₹${res.daily_profit_lock}.`);
      } catch (e) {
        showBanner('error', e.message);
      }
    });

    unlockBtn.addEventListener('click', async () => {
      if (useLocalFallback) {
        fallbackState.portfolio.kill_switch_triggered = false;
        renderSnapshot(fallbackState.ticks, fallbackState.portfolio);
        return;
      }
      try {
        const res = await apiPost('/api/risk/config', {
          daily_max_loss: parseFloat(maxLossIn.value) || 5000,
          daily_profit_lock: parseFloat(profitLockIn.value) || 10000,
          unlock_kill_switch: true
        });
        renderSnapshot(null, res);
        showBanner('ok', 'Daily Kill-Switch unlocked.');
      } catch (e) {
        showBanner('error', e.message);
      }
    });

    addSymBtn.addEventListener('click', () => {
      const sym = (addSymIn.value || '').trim().toUpperCase();
      if (!sym) return;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ action: 'add_symbol', symbol: sym, ltp: 185 }));
      } else if (!fallbackState.ticks.find((t) => t.symbol === sym)) {
        fallbackState.ticks.push({ symbol: sym, ltp: 185, open: 185, bid: 184.8, ask: 185.2, vol: 12000, change_pct: 0 });
      }
      symIn.value = sym;
      addSymIn.value = '';
    });

    // TradingView / Chartink Webhook endpoint sync & test dispatcher
    const tvUrlIn = document.getElementById('br-tv-url');
    const tvSecretIn = document.getElementById('br-tv-secret');
    const tvPayloadIn = document.getElementById('br-tv-payload');
    const tvTestBtn = document.getElementById('br-tv-test-btn');

    function syncWebhookUrl() {
      if (tvUrlIn) tvUrlIn.value = `${baseHttp()}/api/webhook/tradingview`;
    }
    syncWebhookUrl();
    if (bridgeUrlIn) {
      bridgeUrlIn.addEventListener('input', syncWebhookUrl);
    }

    if (tvTestBtn) {
      tvTestBtn.addEventListener('click', async () => {
        let payload;
        try {
          payload = JSON.parse((tvPayloadIn && tvPayloadIn.value) || '{}');
        } catch (err) {
          showBanner('error', `Invalid Webhook JSON payload: ${err.message}`);
          return;
        }
        const secret = (tvSecretIn && tvSecretIn.value ? tvSecretIn.value : 'TRADESIM-LOCAL-WEBHOOK').trim();
        payload.secret = secret;
        const action = String(payload.action || 'BUY').toUpperCase();
        const symbol = String(payload.symbol || symIn.value || 'NIFTY 25500 CE').trim().toUpperCase();
        const qty = Math.max(1, parseInt(payload.qty, 10) || parseInt(qtyIn.value, 10) || 65);
        const slPts = Number(payload.sl_points) || 0;
        const tpPts = Number(payload.tp_points) || 0;
        const tag = String(payload.tag || 'TradingView').slice(0, 12);

        if (useLocalFallback) {
          if (secret !== 'TRADESIM-LOCAL-WEBHOOK') {
            showBanner('error', 'Invalid webhook secret token.');
            return;
          }
          if (action === 'EXIT') {
            const existing = fallbackState.portfolio.positions.find((p) => p.symbol === symbol);
            if (!existing) {
              showBanner('warn', `Sandbox Webhook: no open position for ${symbol} to exit.`);
              return;
            }
            fallbackPlaceOrder(
              { symbol, side: existing.side === 'BUY' ? 'SELL' : 'BUY', qty: existing.qty, price: existing.ltp },
              { mode_label: `TV-WEBHOOK (${tag})` }
            );
          } else if (action === 'BUY' || action === 'SELL') {
            fallbackPlaceOrder(
              { symbol, side: action, qty, price: 150, sl_points: slPts, tp_points: tpPts },
              { mode_label: `TV-WEBHOOK (${tag})` }
            );
          } else {
            showBanner('error', 'Action must be BUY, SELL, or EXIT.');
            return;
          }
          renderSnapshot(fallbackState.ticks, fallbackState.portfolio);
          showBanner('ok', `Sandbox Webhook executed: ${action} ${qty} ${symbol} [${tag}].`);
          return;
        }

        try {
          const res = await apiPost('/api/webhook/tradingview', {
            secret,
            symbol,
            action,
            qty,
            sl_points: slPts,
            tp_points: tpPts,
            tag: String(payload.tag || 'TradingView')
          });
          renderSnapshot(null, res.portfolio);
          showBanner('ok', res.message || `Webhook executed: ${action} ${qty} ${symbol} (${res.order?.order_id || 'OK'}).`);
        } catch (e) {
          showBanner('error', e.message);
        }
      });
    }

    // Only auto-connect local Trade Socket when running on localhost / 127.0.0.1; on static GitHub Pages start clean Sandbox WS cleanly
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      connectBridgeSocket();
    } else {
      startBrowserFallbackSocket();
    }
  };
})(window.TradeSim);
