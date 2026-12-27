(function (TS) {
  function generateSampleTradebookCsv() {
    const rows = ['trade_date,order_execution_time,symbol,trade_type,quantity,price'];
    const baseDates = [
      ['2026-12-01', 'Tue'], ['2026-12-02', 'Wed'], ['2026-12-03', 'Thu'], ['2026-12-04', 'Fri'],
      ['2026-12-07', 'Mon'], ['2026-12-08', 'Tue'], ['2026-12-09', 'Wed'], ['2026-12-10', 'Thu'],
      ['2026-12-11', 'Fri'], ['2026-12-14', 'Mon'], ['2026-12-15', 'Tue'], ['2026-12-16', 'Wed'],
      ['2026-12-17', 'Thu'], ['2026-12-18', 'Fri']
    ];

    let s = 42;
    const rng = () => { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; };

    baseDates.forEach(([d, dayName]) => {
      // Morning disciplined trades perform well; post-14:00 & Thu expiry overtrading loses!
      const morningCount = 2;
      for (let m = 0; m < morningCount; m++) {
        const entry = Math.round(110 + rng() * 60);
        const win = rng() > 0.36;
        const delta = win ? Math.round(18 + rng() * 28) : -Math.round(14 + rng() * 14);
        const exit = Math.max(5, entry + delta);
        const hh = 9 + m;
        rows.push(`${d},${d}T${String(hh).padStart(2, '0')}:35:00,NIFTY25500CE,buy,65,${entry}`);
        rows.push(`${d},${d}T${String(hh).padStart(2, '0')}:52:00,NIFTY25500CE,sell,65,${exit}`);
      }

      if (dayName === 'Thu' || rng() > 0.55) {
        // Late afternoon revenge / expiry chop trades
        const extra = dayName === 'Thu' ? 4 : 2;
        for (let k = 0; k < extra; k++) {
          const entry = Math.round(80 + rng() * 50);
          const win = rng() > 0.68;
          const delta = win ? Math.round(10 + rng() * 18) : -Math.round(20 + rng() * 28);
          const exit = Math.max(4, entry + delta);
          rows.push(`${d},${d}T14:${15 + k * 10}:00,NIFTY25600PE,buy,65,${entry}`);
          rows.push(`${d},${d}T14:${21 + k * 10}:00,NIFTY25600PE,sell,65,${exit}`);
        }
      }
    });
    return rows.join('\n');
  }

  function parseTradebook(csvText) {
    const rows = TS.parseCsvLines(csvText);
    if (!rows.length) return [];

    // Direct P&L CSV format support (date, pnl, symbol)
    if (rows[0].pnl !== undefined || rows[0].net_pnl !== undefined) {
      return rows.map((r, i) => ({
        date: (r.date || r.trade_date || `Day ${i + 1}`).slice(0, 10),
        timeStr: r.time || r.order_execution_time || `${r.date || '2026-12-01'}T10:00:00`,
        symbol: (r.symbol || 'F&O').toUpperCase(),
        pnl: parseFloat(r.net_pnl ?? r.pnl) || 0
      }));
    }

    // Standard Zerodha/Broker execution log -> FIFO matching per symbol
    const openLots = {};
    const closed = [];
    rows.forEach((r) => {
      const sym = (r.symbol || r.tradingsymbol || 'INSTRUMENT').toUpperCase();
      const side = (r.trade_type || r.side || r.type || '').toLowerCase();
      const qty = Math.abs(parseFloat(r.quantity || r.qty) || 0);
      const price = parseFloat(r.price || r.trade_price || r.avg_price) || 0;
      const dt = r.order_execution_time || r.trade_date || r.date || '2026-12-01T10:00:00';
      const dateOnly = dt.slice(0, 10);
      if (!qty || !price) return;

      openLots[sym] = openLots[sym] || [];
      const isBuy = side.includes('buy') || side === 'b';
      const dir = isBuy ? 1 : -1;

      let rem = qty;
      while (rem > 0 && openLots[sym].length > 0 && openLots[sym][0].dir !== dir) {
        const match = openLots[sym][0];
        const fillQty = Math.min(rem, match.qty);
        const rawPnl = match.dir === 1 ? (price - match.price) * fillQty : (match.price - price) * fillQty;
        closed.push({ date: dateOnly, timeStr: dt, symbol: sym, pnl: rawPnl });
        match.qty -= fillQty;
        rem -= fillQty;
        if (match.qty <= 0) openLots[sym].shift();
      }

      if (rem > 0) {
        openLots[sym].push({ dir, qty: rem, price, dt });
      }
    });
    return closed;
  }

  TS.initJournal = function () {
    const root = document.getElementById('panel-journal');
    if (!root) return;

    const csvIn = document.getElementById('jrn-csv-input');
    const sampleBtn = document.getElementById('jrn-sample-btn');
    const kpiPnl = document.getElementById('jrn-kpi-pnl');
    const kpiWin = document.getElementById('jrn-kpi-win');
    const kpiExp = document.getElementById('jrn-kpi-exp');
    const kpiBestDay = document.getElementById('jrn-kpi-bestday');
    const insightsEl = document.getElementById('jrn-insights');
    const calendarEl = document.getElementById('jrn-calendar');
    const chartEl = document.getElementById('jrn-equity-chart');

    let equityChart = null, equitySeries = null;

    function ensureChart() {
      if (!window.LightweightCharts || equityChart) return;
      equityChart = window.LightweightCharts.createChart(chartEl, {
        layout: { background: { color: '#FFFFFF' }, textColor: '#475569' },
        grid: { vertLines: { color: '#F1F5F9' }, horzLines: { color: '#F1F5F9' } },
        rightPriceScale: { borderColor: '#DCE2EC' },
        timeScale: { borderColor: '#DCE2EC' }
      });
      equitySeries = equityChart.addSeries(window.LightweightCharts.AreaSeries, {
        lineColor: '#0F766E',
        topColor: 'rgba(15, 118, 110, 0.22)',
        bottomColor: 'rgba(15, 118, 110, 0.02)',
        lineWidth: 2
      });
    }

    function analyzeTrades(trades) {
      if (!trades.length) return;
      const totalPnl = trades.reduce((s, t) => s + t.pnl, 0);
      const wins = trades.filter((t) => t.pnl > 0);
      const winRate = (wins.length / trades.length) * 100;
      const expectancy = totalPnl / trades.length;

      // Group by Date, Weekday, and Session Window
      const byDay = {};
      const byWeekday = { Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0 };
      const bySession = { morning: { pnl: 0, n: 0 }, midday: { pnl: 0, n: 0 }, late: { pnl: 0, n: 0 } };
      const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

      let cum = 0;
      const curvePts = [];
      trades.forEach((t, idx) => {
        cum += t.pnl;
        const ts = Math.floor(Date.parse(t.date) / 1000) || (1796083200 + idx * 86400);
        curvePts.push({ time: ts + idx, value: Number(cum.toFixed(2)) });

        byDay[t.date] = byDay[t.date] || { pnl: 0, count: 0 };
        byDay[t.date].pnl += t.pnl;
        byDay[t.date].count++;

        const dObj = new Date(t.date);
        const wd = weekdays[dObj.getDay()];
        if (byWeekday[wd] !== undefined) byWeekday[wd] += t.pnl;

        const m = String(t.timeStr).match(/(\d{2}):(\d{2})/);
        if (m) {
          const mins = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
          if (mins < 690) { bySession.morning.pnl += t.pnl; bySession.morning.n++; }
          else if (mins < 840) { bySession.midday.pnl += t.pnl; bySession.midday.n++; }
          else { bySession.late.pnl += t.pnl; bySession.late.n++; }
        }
      });

      const dayEntries = Object.entries(byDay);
      const bestDay = dayEntries.reduce((best, cur) => (cur[1].pnl > best[1].pnl ? cur : best), dayEntries[0]);

      kpiPnl.textContent = TS.formatSignedINR(totalPnl);
      kpiPnl.className = 'kpi-val ' + (totalPnl >= 0 ? 'val-bull' : 'val-bear');
      kpiWin.textContent = `${winRate.toFixed(1)}% (${trades.length})`;
      kpiExp.textContent = TS.formatSignedINR(expectancy);
      kpiBestDay.textContent = `${TS.formatSignedINR(bestDay[1].pnl)} (${bestDay[0].slice(5)})`;

      ensureChart();
      if (equitySeries) {
        equitySeries.setData(curvePts);
        equityChart.timeScale().fitContent();
      }

      // Render Daily P&L Calendar Heatmap Grid
      calendarEl.innerHTML = dayEntries.map(([d, info]) => {
        const isPos = info.pnl >= 0;
        const bg = isPos ? 'var(--bull-soft)' : 'var(--bear-soft)';
        const col = isPos ? 'var(--bull)' : 'var(--bear)';
        return `
          <div style="background:${bg};border:1px solid var(--border);border-radius:6px;padding:8px 10px;">
            <div class="mono" style="font-size:11px;color:#475569;">${d} (${info.count} trades)</div>
            <div class="mono" style="font-weight:800;color:${col};font-size:13.5px;">${TS.formatSignedINR(info.pnl)}</div>
          </div>
        `;
      }).join('');

      // Behavioral Mistake Detector
      const insights = [];
      const worstWd = Object.entries(byWeekday).sort((a, b) => a[1] - b[1])[0];
      if (worstWd && worstWd[1] < 0) {
        insights.push({
          type: 'is-warn',
          text: `Weekday Leak Detected: ${worstWd[0]} is your worst trading day (${TS.formatSignedINR(worstWd[1])}). Review position sizing or expiry rules on ${worstWd[0]}.`
        });
      }
      if (bySession.late.n > 0 && bySession.late.pnl < 0 && bySession.morning.pnl > 0) {
        insights.push({
          type: 'is-bear',
          text: `Afternoon Revenge / Fatigue Alert: Morning (9:15–11:30) made ${TS.formatSignedINR(bySession.morning.pnl)}, while trades after 14:00 lost ${TS.formatSignedINR(bySession.late.pnl)} across ${bySession.late.n} trades.`
        });
      }
      const overtradeDays = dayEntries.filter(([, inf]) => inf.count > 4);
      const calmDays = dayEntries.filter(([, inf]) => inf.count <= 4);
      const avgOver = overtradeDays.length ? overtradeDays.reduce((s, [, inf]) => s + inf.pnl, 0) / overtradeDays.length : 0;
      const avgCalm = calmDays.length ? calmDays.reduce((s, [, inf]) => s + inf.pnl, 0) / calmDays.length : 0;
      if (overtradeDays.length > 0 && avgOver < avgCalm) {
        insights.push({
          type: 'is-warn',
          text: `Overtrading Pattern: Days with ≤4 trades averaged ${TS.formatSignedINR(avgCalm)}/day vs ${TS.formatSignedINR(avgOver)}/day when taking >4 trades.`
        });
      }
      if (bySession.morning.n > 0 && bySession.morning.pnl > 0) {
        insights.push({
          type: 'is-bull',
          text: `Strongest Edge Window: Morning session (${bySession.morning.n} trades) delivered ${TS.formatSignedINR(bySession.morning.pnl)}.`
        });
      }

      insightsEl.innerHTML = insights.map((it) => `<div class="insight-card ${it.type}">${it.text}</div>`).join('');
    }

    csvIn.addEventListener('change', async () => {
      const f = csvIn.files && csvIn.files[0];
      if (!f) return;
      const text = await f.text();
      const trades = parseTradebook(text);
      if (trades.length) analyzeTrades(trades);
      csvIn.value = '';
    });

    sampleBtn.addEventListener('click', () => {
      analyzeTrades(parseTradebook(generateSampleTradebookCsv()));
    });

    window.addEventListener('resize', () => {
      if (equityChart && chartEl.clientWidth) {
        equityChart.applyOptions({ width: chartEl.clientWidth, height: 210 });
        equityChart.timeScale().fitContent();
      }
    });

    // Load sample dataset immediately so dashboard shines on first view
    analyzeTrades(parseTradebook(generateSampleTradebookCsv()));
  };
})(window.TradeSim);
