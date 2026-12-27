window.TradeSim = window.TradeSim || {};

(function (TS) {
  TS.INDICES = {
    NIFTY: { name: 'NIFTY 50', lotSize: 65, strikeStep: 50, defaultSpot: 25500, defaultIv: 14.5 },
    BANKNIFTY: { name: 'BANK NIFTY', lotSize: 30, strikeStep: 100, defaultSpot: 54200, defaultIv: 16.5 },
    FINNIFTY: { name: 'FIN NIFTY', lotSize: 60, strikeStep: 50, defaultSpot: 28300, defaultIv: 15.0 },
    SENSEX_DEC: { name: 'SENSEX (Dec 2026 Lot 20)', lotSize: 20, strikeStep: 100, defaultSpot: 83000, defaultIv: 14.0 },
    SENSEX_JAN27: { name: 'SENSEX (Jan 2027+ Lot 25)', lotSize: 25, strikeStep: 100, defaultSpot: 83000, defaultIv: 14.0 },
    MIDCPNIFTY: { name: 'MIDCAP NIFTY', lotSize: 120, strikeStep: 25, defaultSpot: 12800, defaultIv: 17.5 }
  };

  TS.formatINR = function (value, decimals = 0) {
    const n = Number(value) || 0;
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n).toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
    return `${sign}₹${abs}`;
  };

  TS.formatSignedINR = function (value, decimals = 0) {
    const n = Number(value) || 0;
    const prefix = n > 0 ? '+' : '';
    return prefix + TS.formatINR(n, decimals);
  };

  // Post-Budget 2026 (effective April 1, 2026) India Statutory Charges
  TS.computeIndiaCharges = function (segment, buyPrice, sellPrice, qty, brokeragePerOrder = 20) {
    const bVal = (Number(buyPrice) || 0) * (Number(qty) || 0);
    const sVal = (Number(sellPrice) || 0) * (Number(qty) || 0);
    const turnover = bVal + sVal;

    let brokerage = 0;
    let stt = 0;
    let exchangeTxn = 0;
    let stampDuty = 0;

    if (segment === 'options') {
      brokerage = (bVal > 0 ? brokeragePerOrder : 0) + (sVal > 0 ? brokeragePerOrder : 0);
      stt = sVal * 0.0015; // Budget 2026: 0.15% on sell premium
      exchangeTxn = turnover * 0.0003503; // NSE options ~0.03503%
      stampDuty = bVal * 0.00003; // 0.003% buy side
    } else if (segment === 'futures') {
      brokerage = Math.min(brokeragePerOrder, bVal * 0.0003) + Math.min(brokeragePerOrder, sVal * 0.0003);
      if (brokeragePerOrder > 0) brokerage = (bVal > 0 ? Math.min(brokeragePerOrder, bVal * 0.0003 || brokeragePerOrder) : 0) + (sVal > 0 ? Math.min(brokeragePerOrder, sVal * 0.0003 || brokeragePerOrder) : 0);
      stt = sVal * 0.0005; // Budget 2026: 0.05% on futures sell
      exchangeTxn = turnover * 0.0000173; // 0.00173%
      stampDuty = bVal * 0.00002; // 0.002% buy side
    } else if (segment === 'intraday') {
      brokerage = (bVal > 0 ? Math.min(brokeragePerOrder, bVal * 0.0003) : 0) + (sVal > 0 ? Math.min(brokeragePerOrder, sVal * 0.0003) : 0);
      stt = sVal * 0.00025; // 0.025% sell side
      exchangeTxn = turnover * 0.0000297;
      stampDuty = bVal * 0.00003;
    } else {
      // Equity Delivery
      brokerage = 0; // Zero delivery brokerage (discount model)
      stt = turnover * 0.001; // 0.1% both sides
      exchangeTxn = turnover * 0.0000297;
      stampDuty = bVal * 0.00015; // 0.015% buy side
    }

    const sebi = turnover * 0.000001; // Rs 10 per crore
    const gst = (brokerage + exchangeTxn + sebi) * 0.18;
    const totalCharges = brokerage + stt + exchangeTxn + sebi + stampDuty + gst;
    const grossPnl = sVal - bVal;
    const netPnl = grossPnl - totalCharges;
    const breakevenPts = qty > 0 ? totalCharges / qty : 0;

    return {
      turnover,
      brokerage,
      stt,
      exchangeTxn,
      sebi,
      stampDuty,
      gst,
      totalCharges,
      grossPnl,
      netPnl,
      breakevenPts
    };
  };

  // Seeded deterministic PRNG for realistic multi-session market datasets
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  TS.getBuiltInDataset = function (key) {
    const configs = {
      'NIFTY_5M': { label: 'NIFTY 50 (5-Min Intraday • 15 Sessions)', base: 25180, vol: 26, bars: 450, isIntraday: true, seed: 202612 },
      'BANKNIFTY_5M': { label: 'BANK NIFTY (5-Min Intraday • 15 Sessions)', base: 53650, vol: 62, bars: 450, isIntraday: true, seed: 202699 },
      'NIFTY_DAILY': { label: 'NIFTY 50 (Daily Swing • 220 Trading Days)', base: 23400, vol: 175, bars: 220, isIntraday: false, seed: 202601 }
    };
    const cfg = configs[key] || configs.NIFTY_5M;
    const rng = makeRng(cfg.seed);
    const series = [];

    let price = cfg.base;
    let trend = 0;
    // Start Dec 1, 2026 09:15 IST in UTC epoch seconds (approximate clean trading timestamps for LightweightCharts)
    let curTs = Math.floor(Date.UTC(2026, 10, 2, 3, 45, 0) / 1000);
    let sessionBars = 0;

    for (let i = 0; i < cfg.bars; i++) {
      if (i % 28 === 0) {
        trend = (rng() - 0.46) * (cfg.vol * 0.25);
      }
      const open = price;
      const shock = (rng() - 0.49) * cfg.vol + trend;
      const close = Math.max(100, Number((open + shock).toFixed(2)));
      const wickUp = rng() * cfg.vol * 0.65;
      const wickDown = rng() * cfg.vol * 0.65;
      const high = Number((Math.max(open, close) + wickUp).toFixed(2));
      const low = Number((Math.min(open, close) - wickDown).toFixed(2));

      series.push({
        time: curTs,
        open,
        high,
        low,
        close,
        label: new Date(curTs * 1000).toISOString().slice(0, cfg.isIntraday ? 16 : 10).replace('T', ' ')
      });

      price = close;
      if (cfg.isIntraday) {
        sessionBars++;
        if (sessionBars >= 30) {
          // Jump to next trading day 09:15 IST + small gap
          sessionBars = 0;
          curTs += 18 * 3600;
          price = Number((price + (rng() - 0.48) * cfg.vol * 1.4).toFixed(2));
        } else {
          curTs += 300; // 5 min
        }
      } else {
        curTs += 86400;
      }
    }
    return { meta: cfg, bars: series };
  };

  TS.parseCsvLines = function (text) {
    const lines = String(text || '').trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ''));
    return lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const obj = {};
      headers.forEach((h, i) => {
        obj[h] = cols[i] !== undefined ? cols[i] : '';
      });
      return obj;
    });
  };

  TS.parseOhlcvCsv = function (text) {
    const rows = TS.parseCsvLines(text);
    const out = [];
    rows.forEach((r, idx) => {
      const o = parseFloat(r.open || r.o);
      const h = parseFloat(r.high || r.h);
      const l = parseFloat(r.low || r.l);
      const c = parseFloat(r.close || r.c);
      if (!Number.isFinite(o) || !Number.isFinite(c)) return;
      const rawDate = r.date || r.time || r.timestamp || r.datetime;
      let ts = Math.floor(Date.parse(rawDate) / 1000);
      if (!Number.isFinite(ts)) {
        ts = Math.floor(Date.UTC(2026, 0, 1) / 1000) + idx * 300;
      }
      out.push({
        time: ts,
        open: o,
        high: Number.isFinite(h) ? h : Math.max(o, c),
        low: Number.isFinite(l) ? l : Math.min(o, c),
        close: c,
        label: rawDate || `Bar ${idx + 1}`
      });
    });
    // Ensure strictly ascending time for LightweightCharts
    out.sort((a, b) => a.time - b.time);
    for (let i = 1; i < out.length; i++) {
      if (out[i].time <= out[i - 1].time) out[i].time = out[i - 1].time + 60;
    }
    return out;
  };

  TS.activateModule = function (moduleId) {
    document.querySelectorAll('[data-module-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-module-tab') === moduleId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-module-panel]').forEach((panel) => {
      panel.classList.toggle('is-active', panel.getAttribute('data-module-panel') === moduleId);
    });
    // Dispatch resize so LightweightCharts fits newly visible panels
    setTimeout(() => window.dispatchEvent(new Event('resize')), 40);
  };

  TS.initShell = function () {
    document.querySelectorAll('[data-module-tab]').forEach((btn) => {
      btn.addEventListener('click', () => TS.activateModule(btn.getAttribute('data-module-tab')));
    });
  };
})(window.TradeSim);
