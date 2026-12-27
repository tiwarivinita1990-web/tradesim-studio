(function (TS) {
  function calcEma(values, period) {
    const k = 2 / (period + 1);
    const out = new Array(values.length).fill(null);
    let ema = values[0];
    for (let i = 0; i < values.length; i++) {
      ema = i === 0 ? values[0] : values[i] * k + ema * (1 - k);
      if (i >= period - 1) out[i] = Number(ema.toFixed(2));
    }
    return out;
  }

  function calcRsi(values, period = 14) {
    const out = new Array(values.length).fill(null);
    if (values.length <= period) return out;
    let gains = 0, losses = 0;
    for (let i = 1; i <= period; i++) {
      const d = values[i] - values[i - 1];
      if (d >= 0) gains += d;
      else losses -= d;
    }
    let avgG = gains / period;
    let avgL = losses / period;
    out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    for (let i = period + 1; i < values.length; i++) {
      const d = values[i] - values[i - 1];
      avgG = (avgG * (period - 1) + (d > 0 ? d : 0)) / period;
      avgL = (avgL * (period - 1) + (d < 0 ? -d : 0)) / period;
      out[i] = avgL === 0 ? 100 : Number((100 - 100 / (1 + avgG / avgL)).toFixed(2));
    }
    return out;
  }

  function calcSuperTrend(bars, period = 10, mult = 3) {
    const st = new Array(bars.length).fill(null);
    const dir = new Array(bars.length).fill(1);
    const tr = bars.map((b, i) => {
      if (i === 0) return b.high - b.low;
      const pc = bars[i - 1].close;
      return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    });
    const atr = calcEma(tr, period);
    let upperBand = 0, lowerBand = 0, prevDir = 1;

    for (let i = 0; i < bars.length; i++) {
      if (atr[i] === null) continue;
      const hl2 = (bars[i].high + bars[i].low) / 2;
      let basicUpper = hl2 + mult * atr[i];
      let basicLower = hl2 - mult * atr[i];

      if (i > 0 && st[i - 1] !== null) {
        upperBand = (basicUpper < upperBand || bars[i - 1].close > upperBand) ? basicUpper : upperBand;
        lowerBand = (basicLower > lowerBand || bars[i - 1].close < lowerBand) ? basicLower : lowerBand;
      } else {
        upperBand = basicUpper;
        lowerBand = basicLower;
      }

      if (bars[i].close > upperBand) prevDir = 1;
      else if (bars[i].close < lowerBand) prevDir = -1;

      dir[i] = prevDir;
      st[i] = Number((prevDir === 1 ? lowerBand : upperBand).toFixed(2));
    }
    return { values: st, dir };
  }

  function runStrategyEngine(bars, opts) {
    const closes = bars.map((b) => b.close);
    const trades = [];
    const equityCurve = [];
    let capital = opts.capital;
    let peak = capital;
    let maxDd = 0;
    let maxDdPct = 0;
    let totalCharges = 0;
    let pos = null;

    let fastLine = null, slowLine = null, rsiLine = null, stData = null;
    if (opts.strategy === 'ema') {
      fastLine = calcEma(closes, opts.param1);
      slowLine = calcEma(closes, opts.param2);
    } else if (opts.strategy === 'rsi') {
      rsiLine = calcRsi(closes, 14);
    } else if (opts.strategy === 'supertrend') {
      stData = calcSuperTrend(bars, opts.param1, Math.max(1, opts.param2 / 2));
    }

    function closePos(bar, exitPrice, reason) {
      if (!pos) return;
      const qty = opts.qty;
      const rawExit = pos.side === 'LONG' ? exitPrice - opts.slippage : exitPrice + opts.slippage;
      const buyPx = pos.side === 'LONG' ? pos.entryPrice : rawExit;
      const sellPx = pos.side === 'LONG' ? rawExit : pos.entryPrice;
      const ch = opts.applyCharges ? TS.computeIndiaCharges('futures', buyPx, sellPx, qty, 20) : {
        totalCharges: 0,
        grossPnl: (sellPx - buyPx) * qty,
        netPnl: (sellPx - buyPx) * qty
      };
      capital += ch.netPnl;
      totalCharges += ch.totalCharges;
      trades.push({
        side: pos.side,
        entryTime: pos.entryTime,
        entryLabel: pos.entryLabel,
        entryPrice: pos.entryPrice,
        exitTime: bar.time,
        exitLabel: bar.label,
        exitPrice: Number(rawExit.toFixed(2)),
        grossPnl: ch.grossPnl,
        charges: ch.totalCharges,
        netPnl: ch.netPnl,
        reason
      });
      pos = null;
    }

    function openPos(bar, side) {
      const entryPrice = side === 'LONG' ? bar.close + opts.slippage : bar.close - opts.slippage;
      pos = {
        side,
        entryTime: bar.time,
        entryLabel: bar.label,
        entryPrice: Number(entryPrice.toFixed(2)),
        sl: opts.slPts > 0 ? (side === 'LONG' ? entryPrice - opts.slPts : entryPrice + opts.slPts) : null,
        tp: opts.tpPts > 0 ? (side === 'LONG' ? entryPrice + opts.tpPts : entryPrice - opts.tpPts) : null
      };
    }

    for (let i = 1; i < bars.length; i++) {
      const bar = bars[i];

      // Check Stop-Loss / Target inside bar first
      if (pos) {
        if (pos.side === 'LONG') {
          if (pos.sl !== null && bar.low <= pos.sl) closePos(bar, pos.sl, 'Stop-Loss');
          else if (pos.tp !== null && bar.high >= pos.tp) closePos(bar, pos.tp, 'Target');
        } else {
          if (pos.sl !== null && bar.high >= pos.sl) closePos(bar, pos.sl, 'Stop-Loss');
          else if (pos.tp !== null && bar.low <= pos.tp) closePos(bar, pos.tp, 'Target');
        }
      }

      if (opts.strategy === 'ema' && fastLine[i] !== null && slowLine[i] !== null && fastLine[i - 1] !== null && slowLine[i - 1] !== null) {
        const bullCross = fastLine[i - 1] <= slowLine[i - 1] && fastLine[i] > slowLine[i];
        const bearCross = fastLine[i - 1] >= slowLine[i - 1] && fastLine[i] < slowLine[i];
        if (bullCross) {
          if (pos && pos.side === 'SHORT') closePos(bar, bar.close, 'Signal Flip');
          if (!pos) openPos(bar, 'LONG');
        } else if (bearCross) {
          if (pos && pos.side === 'LONG') closePos(bar, bar.close, 'Signal Flip');
          if (!pos) openPos(bar, 'SHORT');
        }
      } else if (opts.strategy === 'rsi' && rsiLine[i] !== null) {
        if (!pos && rsiLine[i] < opts.param1) {
          openPos(bar, 'LONG');
        } else if (pos && pos.side === 'LONG' && rsiLine[i] > opts.param2) {
          closePos(bar, bar.close, 'RSI Overbought');
        }
      } else if (opts.strategy === 'supertrend' && stData.values[i] !== null && stData.values[i - 1] !== null) {
        if (stData.dir[i - 1] === -1 && stData.dir[i] === 1) {
          if (pos && pos.side === 'SHORT') closePos(bar, bar.close, 'ST Flip');
          if (!pos) openPos(bar, 'LONG');
        } else if (stData.dir[i - 1] === 1 && stData.dir[i] === -1) {
          if (pos && pos.side === 'LONG') closePos(bar, bar.close, 'ST Flip');
          if (!pos) openPos(bar, 'SHORT');
        }
      } else if (opts.strategy === 'orb') {
        const orbN = Math.max(2, opts.param1);
        const barInSession = i % 30;
        if (barInSession >= orbN && barInSession < 28 && !pos) {
          const slice = bars.slice(i - barInSession, i - barInSession + orbN);
          const orbHigh = Math.max(...slice.map((b) => b.high));
          const orbLow = Math.min(...slice.map((b) => b.low));
          if (bar.close > orbHigh) openPos(bar, 'LONG');
          else if (bar.close < orbLow) openPos(bar, 'SHORT');
        } else if (barInSession >= 28 && pos) {
          closePos(bar, bar.close, 'EOD Square-off');
        }
      }

      const m2m = pos ? (pos.side === 'LONG' ? (bar.close - pos.entryPrice) : (pos.entryPrice - bar.close)) * opts.qty : 0;
      const curEq = capital + m2m;
      if (curEq > peak) peak = curEq;
      const dd = peak - curEq;
      const ddPct = peak > 0 ? (dd / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;
      if (ddPct > maxDdPct) maxDdPct = ddPct;
      equityCurve.push({ time: bar.time, value: Number(curEq.toFixed(2)) });
    }

    if (pos) closePos(bars[bars.length - 1], bars[bars.length - 1].close, 'End of Test');

    const wins = trades.filter((t) => t.netPnl > 0);
    const losses = trades.filter((t) => t.netPnl <= 0);
    const grossWin = wins.reduce((s, t) => s + t.netPnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.netPnl, 0));
    const netPnl = capital - opts.capital;
    const winRate = trades.length ? (wins.length / trades.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? 9.99 : 0);
    const expectancy = trades.length ? netPnl / trades.length : 0;

    return {
      trades,
      equityCurve,
      fastLine,
      slowLine,
      stLine: stData ? stData.values : null,
      metrics: {
        netPnl,
        winRate,
        profitFactor,
        maxDd,
        maxDdPct,
        expectancy,
        totalTrades: trades.length,
        totalCharges
      }
    };
  }

  TS.initBacktester = function () {
    const root = document.getElementById('panel-backtest');
    if (!root) return;

    const datasetSel = document.getElementById('bt-dataset');
    const csvInput = document.getElementById('bt-csv-input');
    const strategySel = document.getElementById('bt-strategy');
    const p1Label = document.getElementById('bt-p1-label');
    const p2Label = document.getElementById('bt-p2-label');
    const p1Input = document.getElementById('bt-p1');
    const p2Input = document.getElementById('bt-p2');
    const qtyInput = document.getElementById('bt-qty');
    const capitalInput = document.getElementById('bt-capital');
    const slInput = document.getElementById('bt-sl');
    const tpInput = document.getElementById('bt-tp');
    const chargesCheck = document.getElementById('bt-charges');
    const runBtn = document.getElementById('bt-run-btn');
    const exportBtn = document.getElementById('bt-export-btn');

    const kpiPnl = document.getElementById('bt-kpi-pnl');
    const kpiWin = document.getElementById('bt-kpi-win');
    const kpiPf = document.getElementById('bt-kpi-pf');
    const kpiDd = document.getElementById('bt-kpi-dd');
    const kpiExp = document.getElementById('bt-kpi-exp');
    const ledgerBody = document.getElementById('bt-ledger-body');

    const candleEl = document.getElementById('bt-candle-chart');
    const equityEl = document.getElementById('bt-equity-chart');

    let customBars = null;
    let lastResult = null;
    let candleChart = null, candleSeries = null, markerPlugin = null, overlay1 = null, overlay2 = null;
    let equityChart = null, equitySeries = null;

    function syncStrategyLabels() {
      const s = strategySel.value;
      if (s === 'ema') {
        p1Label.textContent = 'Fast EMA Period';
        p2Label.textContent = 'Slow EMA Period';
        p1Input.value = 9;
        p2Input.value = 21;
      } else if (s === 'rsi') {
        p1Label.textContent = 'RSI Buy Below';
        p2Label.textContent = 'RSI Exit Above';
        p1Input.value = 35;
        p2Input.value = 65;
      } else if (s === 'supertrend') {
        p1Label.textContent = 'ATR Period';
        p2Label.textContent = 'Multiplier (×0.5)';
        p1Input.value = 10;
        p2Input.value = 6; // 3.0
      } else {
        p1Label.textContent = 'ORB Opening Bars';
        p2Label.textContent = 'Reserved';
        p1Input.value = 3;
        p2Input.value = 0;
      }
    }

    function ensureCharts() {
      if (!window.LightweightCharts) return;
      if (!candleChart) {
        candleChart = window.LightweightCharts.createChart(candleEl, {
          layout: { background: { color: '#FFFFFF' }, textColor: '#475569' },
          grid: { vertLines: { color: '#F1F5F9' }, horzLines: { color: '#F1F5F9' } },
          rightPriceScale: { borderColor: '#DCE2EC' },
          timeScale: { borderColor: '#DCE2EC', timeVisible: true }
        });
        candleSeries = candleChart.addSeries(window.LightweightCharts.CandlestickSeries, {
          upColor: '#0F766E',
          downColor: '#B91C1C',
          borderVisible: false,
          wickUpColor: '#0F766E',
          wickDownColor: '#B91C1C'
        });
        overlay1 = candleChart.addSeries(window.LightweightCharts.LineSeries, { color: '#1E3A8A', lineWidth: 1.5, priceLineVisible: false });
        overlay2 = candleChart.addSeries(window.LightweightCharts.LineSeries, { color: '#B45309', lineWidth: 1.5, priceLineVisible: false });
        markerPlugin = window.LightweightCharts.createSeriesMarkers(candleSeries, []);
      }

      if (!equityChart) {
        equityChart = window.LightweightCharts.createChart(equityEl, {
          layout: { background: { color: '#FFFFFF' }, textColor: '#475569' },
          grid: { vertLines: { color: '#F1F5F9' }, horzLines: { color: '#F1F5F9' } },
          rightPriceScale: { borderColor: '#DCE2EC' },
          timeScale: { borderColor: '#DCE2EC', timeVisible: true }
        });
        equitySeries = equityChart.addSeries(window.LightweightCharts.AreaSeries, {
          lineColor: '#1E3A8A',
          topColor: 'rgba(30, 58, 138, 0.20)',
          bottomColor: 'rgba(30, 58, 138, 0.02)',
          lineWidth: 2
        });
      }
    }

    function executeBacktest() {
      const bars = customBars || TS.getBuiltInDataset(datasetSel.value).bars;
      const opts = {
        strategy: strategySel.value,
        param1: parseInt(p1Input.value, 10) || 9,
        param2: parseInt(p2Input.value, 10) || 21,
        qty: Math.max(1, parseInt(qtyInput.value, 10) || 65),
        capital: Math.max(10000, parseFloat(capitalInput.value) || 500000),
        slPts: Math.max(0, parseFloat(slInput.value) || 0),
        tpPts: Math.max(0, parseFloat(tpInput.value) || 0),
        slippage: 0.5,
        applyCharges: chargesCheck.checked
      };

      const res = runStrategyEngine(bars, opts);
      lastResult = res;

      const m = res.metrics;
      kpiPnl.textContent = TS.formatSignedINR(m.netPnl);
      kpiPnl.className = 'kpi-val ' + (m.netPnl >= 0 ? 'val-bull' : 'val-bear');
      kpiWin.textContent = `${m.winRate.toFixed(1)}% (${m.totalTrades})`;
      kpiPf.textContent = m.profitFactor.toFixed(2);
      kpiDd.textContent = `${TS.formatINR(m.maxDd)} (${m.maxDdPct.toFixed(1)}%)`;
      kpiExp.textContent = TS.formatSignedINR(m.expectancy);

      ensureCharts();
      if (candleSeries) {
        candleSeries.setData(bars.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })));
        if (res.fastLine && res.slowLine) {
          overlay1.setData(bars.map((b, i) => res.fastLine[i] !== null ? { time: b.time, value: res.fastLine[i] } : null).filter(Boolean));
          overlay2.setData(bars.map((b, i) => res.slowLine[i] !== null ? { time: b.time, value: res.slowLine[i] } : null).filter(Boolean));
        } else if (res.stLine) {
          overlay1.setData(bars.map((b, i) => res.stLine[i] !== null ? { time: b.time, value: res.stLine[i] } : null).filter(Boolean));
          overlay2.setData([]);
        } else {
          overlay1.setData([]);
          overlay2.setData([]);
        }

        const markers = [];
        res.trades.forEach((t) => {
          markers.push({
            time: t.entryTime,
            position: t.side === 'LONG' ? 'belowBar' : 'aboveBar',
            color: t.side === 'LONG' ? '#0F766E' : '#B91C1C',
            shape: t.side === 'LONG' ? 'arrowUp' : 'arrowDown',
            text: t.side === 'LONG' ? 'B' : 'S'
          });
        });
        markers.sort((a, b) => a.time - b.time);
        if (markerPlugin) markerPlugin.setMarkers(markers);
        candleChart.timeScale().fitContent();
      }

      if (equitySeries) {
        equitySeries.setData(res.equityCurve);
        equityChart.timeScale().fitContent();
      }

      ledgerBody.innerHTML = res.trades.slice(-100).reverse().map((t, i) => `
        <tr>
          <td>${res.trades.length - i}</td>
          <td><span class="badge-tag ${t.side === 'LONG' ? 'buy' : 'sell'}">${t.side}</span></td>
          <td class="mono">${t.entryLabel}</td>
          <td class="num">${t.entryPrice.toFixed(1)}</td>
          <td class="num">${t.exitPrice.toFixed(1)}</td>
          <td>${t.reason}</td>
          <td class="num">${TS.formatINR(t.charges)}</td>
          <td class="num ${t.netPnl >= 0 ? 'val-bull' : 'val-bear'}">${TS.formatSignedINR(t.netPnl)}</td>
        </tr>
      `).join('') || '<tr><td colspan="8" style="text-align:center;color:#64748B;">No trades triggered under these parameters.</td></tr>';

      exportBtn.disabled = res.trades.length === 0;
    }

    csvInput.addEventListener('change', async () => {
      const f = csvInput.files && csvInput.files[0];
      if (!f) return;
      const text = await f.text();
      const parsed = TS.parseOhlcvCsv(text);
      if (parsed.length >= 20) {
        customBars = parsed;
        executeBacktest();
      }
      csvInput.value = '';
    });

    datasetSel.addEventListener('change', () => {
      customBars = null;
      executeBacktest();
    });

    strategySel.addEventListener('change', () => {
      syncStrategyLabels();
      executeBacktest();
    });

    runBtn.addEventListener('click', executeBacktest);

    exportBtn.addEventListener('click', () => {
      if (!lastResult || !lastResult.trades.length) return;
      const rows = ['Side,EntryTime,EntryPrice,ExitTime,ExitPrice,Reason,Charges,NetPnL'];
      lastResult.trades.forEach((t) => {
        rows.push(`${t.side},${t.entryLabel},${t.entryPrice},${t.exitLabel},${t.exitPrice},${t.reason},${t.charges.toFixed(2)},${t.netPnl.toFixed(2)}`);
      });
      const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'tradesim-backtest-ledger.csv';
      a.click();
    });

    window.addEventListener('resize', () => {
      if (candleChart && candleEl.clientWidth) {
        candleChart.applyOptions({ width: candleEl.clientWidth, height: 320 });
        candleChart.timeScale().fitContent();
      }
      if (equityChart && equityEl.clientWidth) {
        equityChart.applyOptions({ width: equityEl.clientWidth, height: 210 });
        equityChart.timeScale().fitContent();
      }
    });

    syncStrategyLabels();
    executeBacktest();
  };
})(window.TradeSim);
