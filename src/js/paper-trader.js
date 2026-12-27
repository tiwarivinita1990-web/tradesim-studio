(function (TS) {
  const STORAGE_KEY = 'tradesim_paper_state_v1';

  TS.initPaperTrader = function () {
    const root = document.getElementById('panel-paper');
    if (!root) return;

    const datasetSel = document.getElementById('pp-dataset');
    const qtyIn = document.getElementById('pp-qty');
    const slIn = document.getElementById('pp-sl');
    const tpIn = document.getElementById('pp-tp');
    const stepBtn = document.getElementById('pp-step-btn');
    const step5Btn = document.getElementById('pp-step5-btn');
    const playBtn = document.getElementById('pp-play-btn');
    const resetBtn = document.getElementById('pp-reset-btn');
    const slider = document.getElementById('pp-slider');
    const buyBtn = document.getElementById('pp-buy-btn');
    const sellBtn = document.getElementById('pp-sell-btn');
    const flatBtn = document.getElementById('pp-flat-btn');
    const chartEl = document.getElementById('pp-candle-chart');

    const kpiCap = document.getElementById('pp-kpi-capital');
    const kpiRealized = document.getElementById('pp-kpi-realized');
    const kpiMtm = document.getElementById('pp-kpi-mtm');
    const kpiPos = document.getElementById('pp-kpi-pos');
    const logBody = document.getElementById('pp-log-body');
    const barReadout = document.getElementById('pp-bar-readout');

    let bars = TS.getBuiltInDataset('NIFTY_5M').bars;
    let cursor = 60;
    let playTimer = null;

    let chart = null, series = null, entryLine = null, slLine = null, tpLine = null;

    let state = {
      startCapital: 500000,
      realizedPnl: 0,
      pos: null, // { side, qty, entryPrice, sl, tp, entryLabel }
      history: []
    };

    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.realizedPnl === 'number') state = parsed;
      }
    } catch (_) {}

    function persist() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (_) {}
    }

    function ensureChart() {
      if (!window.LightweightCharts || chart) return;
      chart = window.LightweightCharts.createChart(chartEl, {
        layout: { background: { color: '#FFFFFF' }, textColor: '#475569' },
        grid: { vertLines: { color: '#F1F5F9' }, horzLines: { color: '#F1F5F9' } },
        rightPriceScale: { borderColor: '#DCE2EC' },
        timeScale: { borderColor: '#DCE2EC', timeVisible: true }
      });
      series = chart.addSeries(window.LightweightCharts.CandlestickSeries, {
        upColor: '#0F766E',
        downColor: '#B91C1C',
        borderVisible: false,
        wickUpColor: '#0F766E',
        wickDownColor: '#B91C1C'
      });
    }

    function clearPriceLines() {
      if (!series) return;
      if (entryLine) { series.removePriceLine(entryLine); entryLine = null; }
      if (slLine) { series.removePriceLine(slLine); slLine = null; }
      if (tpLine) { series.removePriceLine(tpLine); tpLine = null; }
    }

    function syncPriceLines() {
      clearPriceLines();
      if (!series || !state.pos) return;
      entryLine = series.createPriceLine({ price: state.pos.entryPrice, color: '#1E3A8A', lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: `${state.pos.side} @ ${state.pos.entryPrice}` });
      if (state.pos.sl) slLine = series.createPriceLine({ price: state.pos.sl, color: '#B91C1C', lineWidth: 1.5, lineStyle: 2, axisLabelVisible: true, title: 'SL' });
      if (state.pos.tp) tpLine = series.createPriceLine({ price: state.pos.tp, color: '#0F766E', lineWidth: 1.5, lineStyle: 2, axisLabelVisible: true, title: 'TP' });
    }

    function closeCurrentPos(exitPrice, barLabel, reason) {
      if (!state.pos) return;
      const p = state.pos;
      const buyPx = p.side === 'LONG' ? p.entryPrice : exitPrice;
      const sellPx = p.side === 'LONG' ? exitPrice : p.entryPrice;
      const ch = TS.computeIndiaCharges('futures', buyPx, sellPx, p.qty, 20);
      state.realizedPnl += ch.netPnl;
      state.history.unshift({
        side: p.side,
        qty: p.qty,
        entryPrice: p.entryPrice,
        exitPrice: Number(exitPrice.toFixed(2)),
        reason,
        time: barLabel,
        charges: ch.totalCharges,
        netPnl: ch.netPnl
      });
      state.pos = null;
      persist();
    }

    function enterOrder(side) {
      const bar = bars[cursor];
      if (!bar) return;
      const qty = Math.max(1, parseInt(qtyIn.value, 10) || 65);
      const slPts = Math.max(0, parseFloat(slIn.value) || 0);
      const tpPts = Math.max(0, parseFloat(tpIn.value) || 0);

      if (state.pos && state.pos.side !== side) {
        closeCurrentPos(bar.close, bar.label, 'Manual Flip');
      } else if (state.pos && state.pos.side === side) {
        return;
      }

      const px = bar.close;
      state.pos = {
        side,
        qty,
        entryPrice: px,
        sl: slPts > 0 ? (side === 'LONG' ? px - slPts : px + slPts) : null,
        tp: tpPts > 0 ? (side === 'LONG' ? px + tpPts : px - tpPts) : null,
        entryLabel: bar.label
      };
      persist();
      render();
    }

    function advanceBars(n) {
      for (let k = 0; k < n; k++) {
        if (cursor >= bars.length - 1) {
          stopAutoPlay();
          break;
        }
        cursor++;
        const bar = bars[cursor];
        if (state.pos) {
          const p = state.pos;
          if (p.side === 'LONG') {
            if (p.sl !== null && bar.low <= p.sl) closeCurrentPos(p.sl, bar.label, 'Auto SL Hit');
            else if (p.tp !== null && bar.high >= p.tp) closeCurrentPos(p.tp, bar.label, 'Auto Target Hit');
          } else {
            if (p.sl !== null && bar.high >= p.sl) closeCurrentPos(p.sl, bar.label, 'Auto SL Hit');
            else if (p.tp !== null && bar.low <= p.tp) closeCurrentPos(p.tp, bar.label, 'Auto Target Hit');
          }
        }
      }
      render();
    }

    function stopAutoPlay() {
      if (playTimer) {
        clearInterval(playTimer);
        playTimer = null;
      }
      playBtn.textContent = 'Play Replay';
    }

    function render() {
      ensureChart();
      const slice = bars.slice(0, cursor + 1);
      const curBar = bars[cursor];
      if (series) {
        series.setData(slice.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })));
        syncPriceLines();
      }

      slider.max = String(bars.length - 1);
      slider.value = String(cursor);
      barReadout.textContent = `Bar ${cursor + 1}/${bars.length} • ${curBar.label} • LTP: ${curBar.close.toFixed(1)}`;

      let mtm = 0;
      if (state.pos) {
        const diff = state.pos.side === 'LONG' ? (curBar.close - state.pos.entryPrice) : (state.pos.entryPrice - curBar.close);
        mtm = diff * state.pos.qty;
        kpiPos.textContent = `${state.pos.side} ${state.pos.qty} @ ${state.pos.entryPrice.toFixed(1)}`;
        kpiPos.className = 'kpi-val ' + (state.pos.side === 'LONG' ? 'val-bull' : 'val-bear');
      } else {
        kpiPos.textContent = 'FLAT (No Position)';
        kpiPos.className = 'kpi-val';
      }

      const eq = state.startCapital + state.realizedPnl + mtm;
      kpiCap.textContent = TS.formatINR(eq);
      kpiRealized.textContent = TS.formatSignedINR(state.realizedPnl);
      kpiRealized.className = 'kpi-val ' + (state.realizedPnl >= 0 ? 'val-bull' : 'val-bear');
      kpiMtm.textContent = TS.formatSignedINR(mtm);
      kpiMtm.className = 'kpi-val ' + (mtm >= 0 ? 'val-bull' : 'val-bear');

      flatBtn.disabled = !state.pos;

      logBody.innerHTML = state.history.slice(0, 50).map((t) => `
        <tr>
          <td><span class="badge-tag ${t.side === 'LONG' ? 'buy' : 'sell'}">${t.side}</span></td>
          <td class="mono">${t.qty}</td>
          <td class="num">${t.entryPrice.toFixed(1)}</td>
          <td class="num">${t.exitPrice.toFixed(1)}</td>
          <td>${t.reason}</td>
          <td class="num ${t.netPnl >= 0 ? 'val-bull' : 'val-bear'}">${TS.formatSignedINR(t.netPnl)}</td>
        </tr>
      `).join('') || '<tr><td colspan="6" style="text-align:center;color:#64748B;">No closed paper trades yet. Punch Buy/Sell above and advance candles.</td></tr>';
    }

    datasetSel.addEventListener('change', () => {
      stopAutoPlay();
      bars = TS.getBuiltInDataset(datasetSel.value).bars;
      cursor = 60;
      state.pos = null;
      render();
    });

    stepBtn.addEventListener('click', () => advanceBars(1));
    step5Btn.addEventListener('click', () => advanceBars(5));

    playBtn.addEventListener('click', () => {
      if (playTimer) {
        stopAutoPlay();
      } else {
        playBtn.textContent = 'Pause';
        playTimer = setInterval(() => advanceBars(1), 600);
      }
    });

    slider.addEventListener('input', () => {
      stopAutoPlay();
      cursor = Math.max(10, parseInt(slider.value, 10) || 60);
      render();
    });

    buyBtn.addEventListener('click', () => enterOrder('LONG'));
    sellBtn.addEventListener('click', () => enterOrder('SHORT'));
    flatBtn.addEventListener('click', () => {
      if (!state.pos) return;
      closeCurrentPos(bars[cursor].close, bars[cursor].label, 'Manual Exit');
      render();
    });

    resetBtn.addEventListener('click', () => {
      stopAutoPlay();
      cursor = 60;
      state = { startCapital: 500000, realizedPnl: 0, pos: null, history: [] };
      persist();
      render();
    });

    window.addEventListener('resize', () => {
      if (chart && chartEl.clientWidth) {
        chart.applyOptions({ width: chartEl.clientWidth, height: 320 });
        chart.timeScale().fitContent();
      }
    });

    render();
  };
})(window.TradeSim);
