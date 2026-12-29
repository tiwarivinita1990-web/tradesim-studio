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

  // Seeded deterministic PRNG + Box-Muller Gaussian for coupled VIX-Spot simulation
  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function makeGauss(rng) {
    return function () {
      const u1 = Math.max(1e-7, rng());
      const u2 = rng();
      return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    };
  }

  // Empirical NSE Option Skew & Intraday IV Crush (OTM Puts carry steeper IV skew than OTM Calls)
  TS.calcSkewedIv = function (atmVix, spot, strike, optType, fracOfDay = 0.5, dte = 3) {
    const base = Math.max(6.5, Number(atmVix) || 14.5);
    const pctMoneyness = (spot - strike) / Math.max(1, spot); // +ve below spot (OTM PE), -ve above spot (OTM CE)
    let skewAdj = 0;
    if (pctMoneyness > 0) {
      skewAdj = Math.min(8.5, pctMoneyness * 145.0);
    } else {
      const callOtm = Math.abs(pctMoneyness);
      skewAdj = callOtm > 0.015 ? Math.min(3.5, (callOtm - 0.015) * 65.0) : -Math.min(1.1, callOtm * 45.0);
    }
    const expiryCrush = dte <= 1 ? (1.0 - Math.max(0, Math.min(0.11, fracOfDay * 0.10))) : (1.0 - fracOfDay * 0.03);
    return Math.max(6.0, (base + skewAdj) * expiryCrush);
  };

  TS.DB_REGIMES = {
    ALL_WEATHER: { label: 'All-Weather Mixed Market', vixMean: 14.8, vixVol: 2.2, rho: -0.68, jumpProb: 0.025, drift: 0.08, vrpScale: 0.80 },
    CALM_LOW_VIX: { label: 'Low-VIX Rangebound (<13)', vixMean: 11.8, vixVol: 1.0, rho: -0.52, jumpProb: 0.004, drift: 0.09, vrpScale: 0.74 },
    CRASH_SPIKE: { label: 'Crash & VIX Spike (15→29)', vixMean: 21.5, vixVol: 4.0, rho: -0.78, jumpProb: 0.10, drift: -0.14, vrpScale: 1.18 },
    TRENDING_BULL: { label: 'Steady Bull Trend (VIX 13.5)', vixMean: 13.6, vixVol: 1.8, rho: -0.58, jumpProb: 0.015, drift: 0.18, vrpScale: 0.85 }
  };

  TS.generateVixSpotDatabase = function (opts = {}) {
    const symbol = (opts.symbol || 'NIFTY').toUpperCase();
    const regimeKey = (opts.regime || 'ALL_WEATHER').toUpperCase();
    const preset = TS.DB_REGIMES[regimeKey] || TS.DB_REGIMES.ALL_WEATHER;
    const metaSpec = TS.INDICES[symbol] || TS.INDICES.NIFTY;
    const sessions = Math.max(5, Math.min(260, parseInt(opts.sessions, 10) || 60));
    const startSpot = Math.max(500, Number(opts.startSpot) || metaSpec.defaultSpot);
    const thetaVix = Math.max(8, Math.min(40, Number(opts.vixMean ?? preset.vixMean)));
    const sigVix = Math.max(0.4, Number(opts.vixVol ?? preset.vixVol));
    const corr = Math.max(-0.92, Math.min(-0.15, Number(opts.rho ?? preset.rho)));
    const vrpScale = preset.vrpScale || 0.82;
    const seed = parseInt(opts.seed, 10) || (Math.round(startSpot) + sessions * 31 + regimeKey.length * 97);

    const rng = makeRng(seed);
    const gauss = makeGauss(rng);
    const BARS_PER_DAY = 40;
    const dtDay = 1 / 252;
    const dtBar = dtDay / BARS_PER_DAY;
    const kappa = 3.2;
    const orth = Math.sqrt(Math.max(0, 1 - corr * corr));

    let spot = startSpot;
    let vix = thetaVix;
    let curMs = Date.UTC(2026, 11, 24, 3, 45, 0) - Math.round(sessions * 1.44) * 86400000;
    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const bars = [];
    const sessionList = [];
    let vixMin = vix, vixMax = vix, vixSum = 0;

    for (let sIdx = 0; sIdx < sessions; sIdx++) {
      let dtObj = new Date(curMs);
      while (dtObj.getUTCDay() === 0 || dtObj.getUTCDay() === 6) {
        curMs += 86400000;
        dtObj = new Date(curMs);
      }
      const wDay = dtObj.getUTCDay(); // 1..5
      const dayName = weekdays[wDay - 1] || 'Mon';
      const dte = symbol.startsWith('NIFTY') ? ((2 - wDay + 7) % 7) : ((3 - wDay + 7) % 7);
      const tradeDate = dtObj.toISOString().slice(0, 10);
      const monthKey = `${monthNames[dtObj.getUTCMonth()]} ${dtObj.getUTCFullYear()}`;

      const zGap = gauss();
      const zVgap = corr * zGap + orth * gauss();
      const isEvent = rng() < preset.jumpProb;
      let gapRet = 0;
      if (isEvent) {
        const dir = rng() < 0.72 ? -1 : 1;
        gapRet = dir * (0.008 + rng() * 0.012);
        vix += dir < 0 ? 4.5 : 2.2;
      } else {
        gapRet = ((vix * vrpScale) / 100) * Math.sqrt(dtDay) * 0.50 * zGap;
        vix += kappa * (thetaVix - vix) * (dtDay * 0.5) + sigVix * Math.sqrt(dtDay) * zVgap;
      }
      vix = Math.max(8.5, Math.min(42.0, vix));
      spot = Math.max(500, spot * (1 + gapRet));

      const sessBars = [];
      let sHigh = spot, sLow = spot;
      const sOpen = spot;
      const sOpenTs = Math.floor(Date.UTC(dtObj.getUTCFullYear(), dtObj.getUTCMonth(), dtObj.getUTCDate(), 3, 45, 0) / 1000);

      for (let b = 0; b < BARS_PER_DAY; b++) {
        const frac = b / (BARS_PER_DAY - 1);
        const uMult = frac < 0.16 ? 1.35 : frac > 0.82 ? 1.20 : 0.76;
        const zSpot = gauss();
        const zVix = corr * zSpot + orth * gauss();
        const sigmaBar = ((vix * vrpScale) / 100) * Math.sqrt(dtBar) * uMult;

        const barOpen = spot;
        const ret = preset.drift * dtBar + sigmaBar * zSpot;
        const barClose = Math.max(500, Number((barOpen * (1 + ret)).toFixed(2)));
        const barHigh = Number((Math.max(barOpen, barClose) + Math.abs(gauss() * 0.35 * sigmaBar * barOpen)).toFixed(2));
        const barLow = Number((Math.min(barOpen, barClose) - Math.abs(gauss() * 0.35 * sigmaBar * barOpen)).toFixed(2));

        let dv = kappa * (thetaVix - vix) * dtBar + sigVix * Math.sqrt(dtBar) * Math.sqrt(Math.max(0.5, vix / 15)) * zVix;
        if (dte === 0 && b > 24 && ret > -0.002) dv -= 0.04;
        vix = Number(Math.max(8.5, Math.min(44.0, vix + dv)).toFixed(2));

        vixMin = Math.min(vixMin, vix);
        vixMax = Math.max(vixMax, vix);
        vixSum += vix;

        sHigh = Math.max(sHigh, barHigh);
        sLow = Math.min(sLow, barLow);
        const barTs = sOpenTs + Math.round(b * 560);
        const barObj = {
          time: barTs,
          open: Number(barOpen.toFixed(2)),
          high: barHigh,
          low: barLow,
          close: barClose,
          india_vix: vix,
          trade_date: tradeDate,
          day_of_week: dayName,
          dte,
          label: `${tradeDate} ${String(9 + Math.floor((15 + b * 9.3) / 60)).padStart(2, '0')}:${String(Math.floor((15 + b * 9.3) % 60)).padStart(2, '0')}`
        };
        bars.push(barObj);
        sessBars.push(barObj);
        spot = barClose;
      }

      sessionList.push({
        tradeDate,
        monthKey,
        dayName,
        dte,
        openTs: sOpenTs,
        open: Number(sOpen.toFixed(2)),
        high: Number(sHigh.toFixed(2)),
        low: Number(sLow.toFixed(2)),
        close: spot,
        openVix: sessBars[0].india_vix,
        closeVix: sessBars[sessBars.length - 1].india_vix,
        bars: sessBars
      });
      curMs += 86400000;
    }

    return {
      meta: {
        dataset_key: `SYNTH_${symbol}_${regimeKey}_${sessions}D`,
        name: `${symbol} • ${preset.label} (${sessions}d)`,
        symbol,
        sessions,
        bar_count: bars.length,
        vix_mean: Number((vixSum / Math.max(1, bars.length)).toFixed(2)),
        vix_min: Number(vixMin.toFixed(2)),
        vix_max: Number(vixMax.toFixed(2)),
        rho: corr
      },
      bars,
      sessions: sessionList
    };
  };

  TS.getBuiltInDataset = function (key) {
    if (key === 'BANKNIFTY_5M') {
      const db = TS.generateVixSpotDatabase({ symbol: 'BANKNIFTY', sessions: 15, startSpot: 53650, regime: 'ALL_WEATHER', seed: 202602 });
      return { meta: { label: 'BANK NIFTY • VIX-Coupled 15 Sessions', ...db.meta }, bars: db.bars };
    }
    if (key === 'NIFTY_DAILY') {
      const db = TS.generateVixSpotDatabase({ symbol: 'NIFTY', sessions: 60, startSpot: 23400, regime: 'TRENDING_BULL', seed: 202609 });
      return { meta: { label: 'NIFTY 50 • 60-Session Bull + VIX Series', ...db.meta }, bars: db.bars.filter((_, i) => i % 10 === 0) };
    }
    const db = TS.generateVixSpotDatabase({ symbol: 'NIFTY', sessions: 15, startSpot: 25180, regime: 'ALL_WEATHER', seed: 202601 });
    return { meta: { label: 'NIFTY 50 • VIX-Coupled 15 Sessions', ...db.meta }, bars: db.bars };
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
