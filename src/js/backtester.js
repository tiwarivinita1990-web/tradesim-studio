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
      const basicUpper = hl2 + mult * atr[i];
      const basicLower = hl2 - mult * atr[i];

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

  function computeAnalyticsBundle(trades, capitalEnd, startingCapital, estMargin, equityCurve, ddCurve, totalCharges) {
    const wins = trades.filter((t) => t.netPnl > 0);
    const losses = trades.filter((t) => t.netPnl <= 0);
    const grossWin = wins.reduce((s, t) => s + t.netPnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.netPnl, 0));
    const netPnl = capitalEnd - startingCapital;
    const winRate = trades.length ? (wins.length / trades.length) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? 9.99 : 0);
    const expectancy = trades.length ? netPnl / trades.length : 0;

    let maxWinStreak = 0, maxLossStreak = 0, curWin = 0, curLoss = 0;
    let bestDay = trades.length ? -Infinity : 0;
    let worstDay = trades.length ? Infinity : 0;
    trades.forEach((t) => {
      if (t.netPnl > bestDay) bestDay = t.netPnl;
      if (t.netPnl < worstDay) worstDay = t.netPnl;
      if (t.netPnl > 0) {
        curWin++; curLoss = 0;
        if (curWin > maxWinStreak) maxWinStreak = curWin;
      } else {
        curLoss++; curWin = 0;
        if (curLoss > maxLossStreak) maxLossStreak = curLoss;
      }
    });

    const maxDd = ddCurve.reduce((m, d) => Math.max(m, Math.abs(d.value)), 0);
    const maxDdPct = startingCapital > 0 ? (maxDd / startingCapital) * 100 : 0;
    const roiMarginPct = estMargin > 0 ? (netPnl / estMargin) * 100 : (netPnl / Math.max(1, startingCapital)) * 100;
    const calmarRatio = maxDd > 0 ? netPnl / maxDd : (netPnl > 0 ? 9.99 : 0);
    const avgWin = wins.length ? grossWin / wins.length : 0;
    const avgLoss = losses.length ? -(grossLoss / losses.length) : 0;

    return {
      netPnl,
      winRate,
      profitFactor,
      maxDd,
      maxDdPct,
      expectancy,
      roiMarginPct,
      calmarRatio,
      maxWinStreak,
      maxLossStreak,
      bestDay,
      worstDay,
      avgWin,
      avgLoss,
      estMargin,
      totalTrades: trades.length,
      totalCharges
    };
  }

  function runStrategyEngine(bars, opts) {
    const closes = bars.map((b) => b.close);
    const trades = [];
    const equityCurve = [];
    const ddCurve = [];
    let capital = opts.capital;
    let peak = capital;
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
        month: bar.label.slice(0, 7) || '2026-12',
        entryLabel: pos.entryLabel,
        exitLabel: bar.label,
        entryTime: pos.entryTime,
        exitTime: bar.time,
        entryPrice: pos.entryPrice,
        exitPrice: Number(rawExit.toFixed(2)),
        reason,
        charges: ch.totalCharges,
        netPnl: ch.netPnl
      });
      pos = null;
    }

    function openPos(bar, side) {
      const entryPrice = side === 'LONG' ? bar.close + opts.slippage : bar.close - opts.slippage;
      pos = {
        side,
        entryPrice: Number(entryPrice.toFixed(2)),
        entryTime: bar.time,
        entryLabel: bar.label
      };
    }

    let orbHigh = -Infinity;
    let orbLow = Infinity;
    let curDay = null;
    let barInSession = 0;

    for (let i = 1; i < bars.length; i++) {
      const bar = bars[i];
      const dayKey = bar.label.slice(0, 10);
      if (dayKey !== curDay) {
        curDay = dayKey;
        barInSession = 0;
        orbHigh = bar.high;
        orbLow = bar.low;
      } else {
        barInSession++;
        if (barInSession < 3) {
          orbHigh = Math.max(orbHigh, bar.high);
          orbLow = Math.min(orbLow, bar.low);
        }
      }

      if (pos) {
        if (pos.side === 'LONG') {
          if (opts.sl > 0 && bar.low <= pos.entryPrice - opts.sl) {
            closePos(bar, pos.entryPrice - opts.sl, 'Stop-Loss');
          } else if (opts.tp > 0 && bar.high >= pos.entryPrice + opts.tp) {
            closePos(bar, pos.entryPrice + opts.tp, 'Target Hit');
          }
        } else {
          if (opts.sl > 0 && bar.high >= pos.entryPrice + opts.sl) {
            closePos(bar, pos.entryPrice + opts.sl, 'Stop-Loss');
          } else if (opts.tp > 0 && bar.low <= pos.entryPrice - opts.tp) {
            closePos(bar, pos.entryPrice - opts.tp, 'Target Hit');
          }
        }
      }

      if (opts.strategy === 'ema' && fastLine[i] !== null && slowLine[i] !== null && fastLine[i - 1] !== null && slowLine[i - 1] !== null) {
        if (fastLine[i - 1] <= slowLine[i - 1] && fastLine[i] > slowLine[i]) {
          if (pos && pos.side === 'SHORT') closePos(bar, bar.close, 'Reverse Signal');
          if (!pos) openPos(bar, 'LONG');
        } else if (fastLine[i - 1] >= slowLine[i - 1] && fastLine[i] < slowLine[i]) {
          if (pos && pos.side === 'LONG') closePos(bar, bar.close, 'Reverse Signal');
          if (!pos) openPos(bar, 'SHORT');
        }
      } else if (opts.strategy === 'supertrend' && stData.values[i] !== null && stData.values[i - 1] !== null) {
        if (stData.dir[i - 1] === -1 && stData.dir[i] === 1) {
          if (pos && pos.side === 'SHORT') closePos(bar, bar.close, 'Trend Flip');
          if (!pos) openPos(bar, 'LONG');
        } else if (stData.dir[i - 1] === 1 && stData.dir[i] === -1) {
          if (pos && pos.side === 'LONG') closePos(bar, bar.close, 'Trend Flip');
          if (!pos) openPos(bar, 'SHORT');
        }
      } else if (opts.strategy === 'rsi' && rsiLine[i] !== null && rsiLine[i - 1] !== null) {
        if (rsiLine[i - 1] < opts.param1 && rsiLine[i] >= opts.param1) {
          if (pos && pos.side === 'SHORT') closePos(bar, bar.close, 'RSI Reversal');
          if (!pos) openPos(bar, 'LONG');
        } else if (rsiLine[i - 1] > opts.param2 && rsiLine[i] <= opts.param2) {
          if (pos && pos.side === 'LONG') closePos(bar, bar.close, 'RSI Reversal');
          if (!pos) openPos(bar, 'SHORT');
        }
      } else if (opts.strategy === 'orb') {
        if (barInSession >= 3 && barInSession < 26 && !pos) {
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
      equityCurve.push({ time: bar.time, value: Number(curEq.toFixed(2)) });
      ddCurve.push({ time: bar.time, value: Number((-dd).toFixed(2)) });
    }

    if (pos) closePos(bars[bars.length - 1], bars[bars.length - 1].close, 'End of Test');

    const vixVals = bars.map((b) => Number(b.india_vix || 14.8));
    const vixCurve = bars.map((b, idx) => ({ time: b.time, value: vixVals[idx] }));
    const vixMin = vixVals.length ? Math.min(...vixVals) : 14.8;
    const vixMax = vixVals.length ? Math.max(...vixVals) : 14.8;
    const vixMean = vixVals.length ? (vixVals.reduce((s, v) => s + v, 0) / vixVals.length) : 14.8;

    return {
      mode: 'indicators',
      strategyName: opts.strategy.toUpperCase(),
      underlying: opts.symbol || 'NIFTY',
      trades,
      equityCurve,
      ddCurve,
      vixCurve,
      barsUsed: bars,
      vixSummary: { label: opts.dbLabel || 'Synthetic Feed', mean: vixMean, min: vixMin, max: vixMax, rho: opts.rho ?? -0.68 },
      fastLine,
      slowLine,
      stLine: stData ? stData.values : null,
      dayStats: [],
      monthlyStats: [],
      metrics: computeAnalyticsBundle(trades, capital, opts.capital, opts.capital, equityCurve, ddCurve, totalCharges)
    };
  }

  function groupFlatBarsIntoSessions(bars, fallbackSymbol = 'NIFTY') {
    const map = new Map();
    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    bars.forEach((b) => {
      const ts = Number(b.ts || b.time) || 0;
      const dt = new Date(ts * 1000);
      const tDate = b.trade_date || dt.toISOString().slice(0, 10);
      if (!map.has(tDate)) {
        const w = dt.getUTCDay();
        const dayName = b.day_of_week || weekdays[Math.max(0, Math.min(4, w - 1))] || 'Mon';
        const dte = Number.isFinite(Number(b.dte)) ? Number(b.dte) : (fallbackSymbol.startsWith('NIFTY') ? ((2 - w + 7) % 7) : ((3 - w + 7) % 7));
        const monthKey = `${monthNames[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
        map.set(tDate, {
          tradeDate: tDate,
          monthKey,
          dayName,
          dte,
          openTs: ts,
          open: Number(b.open),
          high: Number(b.high),
          low: Number(b.low),
          close: Number(b.close),
          openVix: Number(b.india_vix || 14.8),
          closeVix: Number(b.india_vix || 14.8),
          bars: []
        });
      }
      const s = map.get(tDate);
      s.high = Math.max(s.high, Number(b.high));
      s.low = Math.min(s.low, Number(b.low));
      s.close = Number(b.close);
      s.closeVix = Number(b.india_vix || 14.8);
      s.bars.push({
        time: ts,
        open: Number(b.open),
        high: Number(b.high),
        low: Number(b.low),
        close: Number(b.close),
        india_vix: Number(b.india_vix || 14.8)
      });
    });
    return Array.from(map.values());
  }

  function runMultiLegOptionsBacktest(strat, sessionsCount, startingCapital, applyCharges, dbSeries) {
    const meta = TS.INDICES[strat.underlying] || TS.INDICES.NIFTY;
    const estMargin = strat.estMargin || 150000;
    const slippagePct = Number(strat.slippagePct ?? 0.5) / 100;
    const activeSet = new Set(strat.activeDays && strat.activeDays.length ? strat.activeDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);

    const dayStatsMap = {
      Mon: { day: 'Mon', count: 0, wins: 0, netPnl: 0 },
      Tue: { day: 'Tue', count: 0, wins: 0, netPnl: 0 },
      Wed: { day: 'Wed', count: 0, wins: 0, netPnl: 0 },
      Thu: { day: 'Thu', count: 0, wins: 0, netPnl: 0 },
      Fri: { day: 'Fri', count: 0, wins: 0, netPnl: 0 }
    };
    const monthlyMap = {};

    const allSessions = (dbSeries && dbSeries.sessions && dbSeries.sessions.length)
      ? dbSeries.sessions
      : TS.generateVixSpotDatabase({ symbol: strat.underlying, sessions: sessionsCount, startSpot: strat.spot || meta.defaultSpot }).sessions;

    const chosenSessions = allSessions.slice(-sessionsCount);
    const trades = [];
    const equityCurve = [];
    const ddCurve = [];
    const vixCurve = [];
    const spotBars = [];
    const barsUsed = [];

    let capital = startingCapital;
    let peak = capital;
    let totalCharges = 0;
    let prevTs = 0;
    let vixSum = 0, vixMin = Infinity, vixMax = -Infinity;

    for (let sIdx = 0; sIdx < chosenSessions.length; sIdx++) {
      const sess = chosenSessions[sIdx];
      const dayName = sess.dayName || 'Mon';
      const tradingDte = Math.max(0.95, Number.isFinite(sess.dte) ? (sess.dte === 0 ? 0.95 : sess.dte) : 3.0);
      const openSpot = sess.open;
      const openVix = Math.max(7.5, (sess.openVix || meta.defaultIv) + (strat.ivShift || 0));

      let openUnix = Number(sess.openTs) || (1760000000 + sIdx * 86400);
      if (openUnix <= prevTs) openUnix = prevTs + 86400;
      prevTs = openUnix;

      vixSum += sess.closeVix;
      vixMin = Math.min(vixMin, sess.openVix, sess.closeVix);
      vixMax = Math.max(vixMax, sess.openVix, sess.closeVix);

      const monthKey = sess.monthKey || '2026-12';
      if (!monthlyMap[monthKey]) monthlyMap[monthKey] = { month: monthKey, count: 0, wins: 0, netPnl: 0 };

      sess.bars.forEach((b) => barsUsed.push({ ...b, trade_date: sess.tradeDate, day_of_week: dayName, dte: sess.dte }));

      if (!activeSet.has(dayName)) {
        spotBars.push({ time: openUnix, open: Number(sess.open.toFixed(1)), high: Number(sess.high.toFixed(1)), low: Number(sess.low.toFixed(1)), close: Number(sess.close.toFixed(1)) });
        equityCurve.push({ time: openUnix, value: Number(capital.toFixed(2)) });
        ddCurve.push({ time: openUnix, value: Number((-(peak - capital)).toFixed(2)) });
        vixCurve.push({ time: openUnix, value: Number(sess.closeVix.toFixed(2)) });
        continue;
      }

      const openLegs = strat.legs.map((l, idx) => {
        const res = TS.resolveStrikeForLeg(openSpot, meta.strikeStep, openVix, tradingDte * 1.45, {
          type: l.type,
          strikeMode: l.strike_mode || 'ATM',
          strikeOffset: l.strike_offset || 0,
          pctOffset: l.pct_offset || 0,
          straddleMult: l.straddle_mult || 0,
          targetPremium: l.target_premium || 100,
          targetDelta: l.target_delta || 0.25
        });
        const skewOpenIv = TS.calcSkewedIv(openVix, openSpot, res.strike, l.type, 0.0, sess.dte);
        const bsOpen = TS.bsPriceAndGreeks(openSpot, res.strike, tradingDte / 252, 0.07, skewOpenIv / 100, l.type);
        const refPx = Math.max(1.0, Number(bsOpen.price.toFixed(1)));
        const slipDir = l.side === 'BUY' ? (1 + slippagePct) : Math.max(0.1, 1 - slippagePct);
        const slippedEntry = Number((refPx * slipDir).toFixed(2));
        const wtPct = Number(l.wait_trade_pct) || 0;
        const waitTrigger = wtPct !== 0 ? Number((refPx * (1 + wtPct / 100)).toFixed(2)) : null;

        return {
          idx,
          side: l.side,
          type: l.type,
          strike: res.strike,
          qty: (l.lots || 1) * meta.lotSize,
          baseRefPx: refPx,
          entryPx: slippedEntry,
          bestFav: slippedEntry,
          wtPct,
          waitTrigger,
          slPct: Number(l.sl_pct) || 0,
          tpPct: Number(l.tp_pct) || 0,
          trailPct: Number(l.trail_pct) || 0,
          reentryRem: Number(l.reentry_max) || 0,
          slPx: l.sl_pct > 0 ? (l.side === 'BUY' ? slippedEntry * (1 - l.sl_pct / 100) : slippedEntry * (1 + l.sl_pct / 100)) : null,
          tpPx: l.tp_pct > 0 ? (l.side === 'BUY' ? slippedEntry * (1 + l.tp_pct / 100) : slippedEntry * (1 - l.tp_pct / 100)) : null,
          status: wtPct !== 0 ? 'WAITING' : 'OPEN',
          exitPx: slippedEntry,
          exitReason: wtPct !== 0 ? 'Un-triggered' : 'EOD',
          realizedLegPnl: 0,
          charges: 0
        };
      });

      let profitLocked = false;
      const lockTrig = Number(strat.lock_profit_trigger) || 0;
      const lockMin = Number(strat.lock_profit_min) || 0;
      const sessBars = sess.bars;

      for (let bIdx = 0; bIdx < sessBars.length; bIdx++) {
        const bar = sessBars[bIdx];
        const frac = bIdx / Math.max(1, sessBars.length - 1);
        const curSpot = bar.close;
        const curVix = Math.max(7.0, (bar.india_vix || openVix) + (strat.ivShift || 0));
        const barDte = Math.max(0.03, tradingDte - frac * 0.92);
        let runningDayOpenPnl = 0;
        let runningDayClosedPnl = 0;
        let triggerSqOffAll = false;

        openLegs.forEach((leg) => {
          runningDayClosedPnl += leg.realizedLegPnl;
          if (leg.status === 'CLOSED') return;

          const legIv = TS.calcSkewedIv(curVix, curSpot, leg.strike, leg.type, frac, sess.dte);
          const bs = TS.bsPriceAndGreeks(curSpot, leg.strike, barDte / 252, 0.07, legIv / 100, leg.type);
          const ltp = Math.max(0.5, Number(bs.price.toFixed(1)));

          if (leg.status === 'WAITING') {
            const fired = leg.wtPct > 0 ? (ltp >= leg.waitTrigger) : (ltp <= leg.waitTrigger);
            if (!fired) return;
            const slipDir = leg.side === 'BUY' ? (1 + slippagePct) : Math.max(0.1, 1 - slippagePct);
            leg.entryPx = Number((ltp * slipDir).toFixed(2));
            leg.bestFav = leg.entryPx;
            leg.slPx = leg.slPct > 0 ? (leg.side === 'BUY' ? leg.entryPx * (1 - leg.slPct / 100) : leg.entryPx * (1 + leg.slPct / 100)) : null;
            leg.tpPx = leg.tpPct > 0 ? (leg.side === 'BUY' ? leg.entryPx * (1 + leg.tpPct / 100) : leg.entryPx * (1 - leg.tpPct / 100)) : null;
            leg.status = 'OPEN';
            leg.exitReason = 'W&T Active';
          }

          if (leg.trailPct > 0) {
            if (leg.side === 'BUY' && ltp > leg.bestFav) {
              leg.bestFav = ltp;
              const tr = ltp * (1 - leg.trailPct / 100);
              if (leg.slPx === null || tr > leg.slPx) leg.slPx = tr;
            } else if (leg.side === 'SELL' && ltp < leg.bestFav) {
              leg.bestFav = ltp;
              const tr = ltp * (1 + leg.trailPct / 100);
              if (leg.slPx === null || tr < leg.slPx) leg.slPx = tr;
            }
          }

          let hit = null;
          if (leg.side === 'BUY') {
            if (leg.slPx !== null && ltp <= leg.slPx) hit = 'Leg SL';
            else if (leg.tpPx !== null && ltp >= leg.tpPx) hit = 'Leg TP';
          } else {
            if (leg.slPx !== null && ltp >= leg.slPx) hit = 'Leg SL';
            else if (leg.tpPx !== null && ltp <= leg.tpPx) hit = 'Leg TP';
          }

          if (hit) {
            const exitSlipDir = leg.side === 'BUY' ? Math.max(0.1, 1 - slippagePct) : (1 + slippagePct);
            const fillOut = Number((ltp * exitSlipDir).toFixed(2));
            const buyPx = leg.side === 'BUY' ? leg.entryPx : fillOut;
            const sellPx = leg.side === 'BUY' ? fillOut : leg.entryPx;
            const ch = applyCharges ? TS.computeIndiaCharges('options', buyPx, sellPx, leg.qty, 20) : {
              totalCharges: 0,
              netPnl: (sellPx - buyPx) * leg.qty
            };
            leg.realizedLegPnl += ch.netPnl;
            leg.charges += ch.totalCharges;
            leg.exitPx = fillOut;
            leg.exitReason = hit;

            if (hit === 'Leg SL' && strat.sq_off_mode === 'ALL_LEGS') {
              leg.status = 'CLOSED';
              triggerSqOffAll = true;
              return;
            }

            if (hit === 'Leg SL' && strat.sl_to_cost_other_leg) {
              openLegs.forEach((other) => {
                if (other !== leg && other.status === 'OPEN') other.slPx = other.entryPx;
              });
            }

            if (hit === 'Leg SL' && leg.reentryRem > 0) {
              leg.reentryRem -= 1;
              leg.entryPx = ltp;
              leg.bestFav = ltp;
              leg.slPx = leg.slPct > 0 ? (leg.side === 'BUY' ? ltp * (1 - leg.slPct / 100) : ltp * (1 + leg.slPct / 100)) : null;
              leg.tpPx = leg.tpPct > 0 ? (leg.side === 'BUY' ? ltp * (1 + leg.tpPct / 100) : ltp * (1 - leg.tpPct / 100)) : null;
              leg.exitReason = 'Re-Entry';
            } else {
              leg.status = 'CLOSED';
            }
          } else {
            runningDayOpenPnl += (leg.side === 'BUY' ? (ltp - leg.entryPx) : (leg.entryPx - ltp)) * leg.qty;
          }
        });

        const totalDayPnl = runningDayClosedPnl + runningDayOpenPnl;
        if (lockTrig > 0 && !profitLocked && totalDayPnl >= lockTrig) profitLocked = true;

        const ovSl = Number(strat.overall_sl) || 0;
        const ovTp = Number(strat.overall_tp) || 0;
        const hitOvSl = ovSl > 0 && totalDayPnl <= -ovSl;
        const hitOvTp = ovTp > 0 && totalDayPnl >= ovTp;
        const hitLockFloor = profitLocked && totalDayPnl <= lockMin;

        if (triggerSqOffAll || hitOvSl || hitOvTp || hitLockFloor) {
          const reasonTag = triggerSqOffAll ? 'SqOff-All on SL' : hitOvSl ? 'Overall Max Loss' : hitOvTp ? 'Overall Target' : 'Profit Lock Hit';
          openLegs.forEach((leg) => {
            if (leg.status !== 'OPEN') return;
            const legIv = TS.calcSkewedIv(curVix, curSpot, leg.strike, leg.type, frac, sess.dte);
            const bs = TS.bsPriceAndGreeks(curSpot, leg.strike, barDte / 252, 0.07, legIv / 100, leg.type);
            const ltp = Math.max(0.5, Number(bs.price.toFixed(1)));
            const buyPx = leg.side === 'BUY' ? leg.entryPx : ltp;
            const sellPx = leg.side === 'BUY' ? ltp : leg.entryPx;
            const ch = applyCharges ? TS.computeIndiaCharges('options', buyPx, sellPx, leg.qty, 20) : {
              totalCharges: 0,
              netPnl: (sellPx - buyPx) * leg.qty
            };
            leg.realizedLegPnl += ch.netPnl;
            leg.charges += ch.totalCharges;
            leg.exitPx = ltp;
            leg.exitReason = reasonTag;
            leg.status = 'CLOSED';
          });
          openLegs.forEach((leg) => { if (leg.status === 'WAITING') leg.status = 'CLOSED'; });
          break;
        }
      }

      const endDte = Math.max(0.02, tradingDte - 0.92);
      const endVix = Math.max(7.0, sess.closeVix + (strat.ivShift || 0));
      openLegs.forEach((leg) => {
        if (leg.status !== 'OPEN') return;
        const legIv = TS.calcSkewedIv(endVix, sess.close, leg.strike, leg.type, 1.0, sess.dte);
        const bs = TS.bsPriceAndGreeks(sess.close, leg.strike, endDte / 252, 0.07, legIv / 100, leg.type);
        const ltp = Math.max(0.5, Number(bs.price.toFixed(1)));
        const buyPx = leg.side === 'BUY' ? leg.entryPx : ltp;
        const sellPx = leg.side === 'BUY' ? ltp : leg.entryPx;
        const ch = applyCharges ? TS.computeIndiaCharges('options', buyPx, sellPx, leg.qty, 20) : {
          totalCharges: 0,
          netPnl: (sellPx - buyPx) * leg.qty
        };
        leg.realizedLegPnl += ch.netPnl;
        leg.charges += ch.totalCharges;
        leg.exitPx = ltp;
        leg.exitReason = '15:15 EOD';
        leg.status = 'CLOSED';
      });

      const dayNetPnl = openLegs.reduce((s, l) => s + l.realizedLegPnl, 0);
      const dayCharges = openLegs.reduce((s, l) => s + l.charges, 0);
      capital += dayNetPnl;
      totalCharges += dayCharges;

      if (capital > peak) peak = capital;
      const dd = peak - capital;

      const ds = dayStatsMap[dayName] || dayStatsMap.Mon;
      ds.count += 1;
      if (dayNetPnl > 0) ds.wins += 1;
      ds.netPnl += dayNetPnl;

      monthlyMap[monthKey].count += 1;
      if (dayNetPnl > 0) monthlyMap[monthKey].wins += 1;
      monthlyMap[monthKey].netPnl += dayNetPnl;

      const strikesLabel = openLegs.map((l) => `${l.side[0]} ${l.strike}${l.type}`).join(' / ');
      const avgEntry = openLegs.reduce((s, l) => s + l.entryPx, 0) / Math.max(1, openLegs.length);
      const avgExit = openLegs.reduce((s, l) => s + l.exitPx, 0) / Math.max(1, openLegs.length);
      const exitTags = Array.from(new Set(openLegs.map((l) => l.exitReason))).join(', ');

      spotBars.push({
        time: openUnix,
        open: Number(sess.open.toFixed(1)),
        high: Number(sess.high.toFixed(1)),
        low: Number(sess.low.toFixed(1)),
        close: Number(sess.close.toFixed(1))
      });
      equityCurve.push({ time: openUnix, value: Number(capital.toFixed(2)) });
      ddCurve.push({ time: openUnix, value: Number((-dd).toFixed(2)) });
      vixCurve.push({ time: openUnix, value: Number(sess.closeVix.toFixed(2)) });

      trades.push({
        side: openLegs.length + 'L OPT',
        month: monthKey,
        entryLabel: `${sess.tradeDate} (${dayName}, VIX ${sess.openVix.toFixed(1)})`,
        exitLabel: exitTags,
        entryTime: openUnix,
        exitTime: openUnix,
        entryPrice: Number(avgEntry.toFixed(1)),
        exitPrice: Number(avgExit.toFixed(1)),
        reason: `${strikesLabel} • ${exitTags}`,
        charges: dayCharges,
        netPnl: dayNetPnl
      });
    }

    const monthlyStats = Object.values(monthlyMap).map((m) => ({
      ...m,
      roiPct: estMargin > 0 ? (m.netPnl / estMargin) * 100 : 0
    }));

    const metaInfo = (dbSeries && dbSeries.meta) || {};
    return {
      mode: 'options',
      strategyName: strat.name,
      underlying: strat.underlying,
      sessions: chosenSessions.length,
      trades,
      spotBars,
      equityCurve,
      ddCurve,
      vixCurve,
      barsUsed,
      vixSummary: {
        label: metaInfo.name || 'Heston VIX-Spot DB',
        mean: Number((vixSum / Math.max(1, chosenSessions.length)).toFixed(2)),
        min: Number((vixMin === Infinity ? 14.5 : vixMin).toFixed(2)),
        max: Number((vixMax === -Infinity ? 14.5 : vixMax).toFixed(2)),
        rho: metaInfo.rho ?? -0.68
      },
      dayStats: Object.values(dayStatsMap),
      monthlyStats,
      metrics: computeAnalyticsBundle(trades, capital, startingCapital, estMargin, equityCurve, ddCurve, totalCharges)
    };
  }

  TS.initBacktester = function () {
    const root = document.getElementById('panel-backtest');
    if (!root) return;

    const modeSel = document.getElementById('bt-mode');
    const dbBadge = document.getElementById('bt-db-badge');
    const dbSourceSel = document.getElementById('bt-db-source');
    const vixBaseIn = document.getElementById('bt-vix-base');
    const vixRhoIn = document.getElementById('bt-vix-rho');
    const dbGenToggle = document.getElementById('bt-db-gen-toggle');
    const dbExportCsvBtn = document.getElementById('bt-db-export-csv-btn');
    const dbGenBox = document.getElementById('bt-db-gen-box');
    const dbGenNameIn = document.getElementById('bt-db-gen-name');
    const dbGenRegimeSel = document.getElementById('bt-db-gen-regime');
    const dbGenSessionsIn = document.getElementById('bt-db-gen-sessions');
    const dbGenSaveBtn = document.getElementById('bt-db-gen-save-btn');
    const dbCsvFileIn = document.getElementById('bt-db-csv-file');
    const vixSummaryEl = document.getElementById('bt-vix-summary');

    const indGroup = document.getElementById('bt-ind-controls');
    const optGroup = document.getElementById('bt-opt-controls');
    const optSummary = document.getElementById('bt-opt-summary');
    const optSessionsSel = document.getElementById('bt-opt-sessions');
    const saveRunBtn = document.getElementById('bt-save-run-btn');
    const saveMsgEl = document.getElementById('bt-save-msg');
    const dayBreakdownWrap = document.getElementById('bt-day-breakdown-wrap');
    const dayBreakdownBody = document.getElementById('bt-day-breakdown-body');
    const monthlyBody = document.getElementById('bt-monthly-body');

    const saveCompareBtn = document.getElementById('bt-save-compare-btn');
    const comparePanel = document.getElementById('bt-compare-panel');
    const compareBody = document.getElementById('bt-compare-body');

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
    const kpiRoi = document.getElementById('bt-kpi-roi');
    const kpiWin = document.getElementById('bt-kpi-win');
    const kpiPf = document.getElementById('bt-kpi-pf');
    const kpiDd = document.getElementById('bt-kpi-dd');
    const kpiCalmar = document.getElementById('bt-kpi-calmar');
    const kpiStreak = document.getElementById('bt-kpi-streak');
    const kpiBestWorst = document.getElementById('bt-kpi-bestworst');
    const kpiAvg = document.getElementById('bt-kpi-avg');
    const kpiExp = document.getElementById('bt-kpi-exp');
    const ledgerBody = document.getElementById('bt-ledger-body');

    const candleEl = document.getElementById('bt-candle-chart');
    const equityEl = document.getElementById('bt-equity-chart');
    const ddEl = document.getElementById('bt-dd-chart');
    const vixEl = document.getElementById('bt-vix-chart');

    const BROWSER_DB_KEY = 'tradesim_custom_db_v1';
    const sqlBarsCache = {};
    let sqlCatalog = [];
    let browserDbStore = {};
    try { browserDbStore = JSON.parse(localStorage.getItem(BROWSER_DB_KEY) || '{}'); } catch (_) {}

    let customBars = null;
    let lastResult = null;
    let variantA = null;
    let activeOptionsConfig = null;
    let candleChart = null, candleSeries = null, markerPlugin = null, overlay1 = null, overlay2 = null;
    let equityChart = null, equitySeries = null;
    let ddChart = null, ddSeries = null;
    let vixChart = null, vixSeries = null;

    function apiBase() {
      if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        return window.location.origin;
      }
      return (document.getElementById('br-server-url')?.value || window.location.origin).replace(/\/$/, '');
    }

    async function safeJsonFetch(url, opts) {
      const r = await fetch(url, opts);
      const raw = await r.text();
      let data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch (_) { data = { detail: raw.slice(0, 120) }; }
      if (!r.ok) throw new Error(data.detail || `HTTP ${r.status}`);
      return data;
    }

    function rebuildSourceDropdown() {
      if (!dbSourceSel) return;
      const prev = dbSourceSel.value;
      const synthOpts = `
        <optgroup label="In-Browser Heston VIX–Spot Engine">
          <option value="SYNTH:ALL_WEATHER">VIX–Spot DB • All-Weather Mixed (VIX ~14.8, ρ -0.68)</option>
          <option value="SYNTH:CALM_LOW_VIX">VIX–Spot DB • Low-VIX Theta Range (VIX ~11.4)</option>
          <option value="SYNTH:CRASH_SPIKE">VIX–Spot DB • Crash &amp; VIX Spike (VIX 15→29)</option>
          <option value="SYNTH:TRENDING_BULL">VIX–Spot DB • Steady Bull Trend (VIX ~13.6)</option>
        </optgroup>
      `;
      const sqlOpts = sqlCatalog.length
        ? `<optgroup label="SQLite Database (tradesim.db Persistent)">${sqlCatalog.map((d) =>
            `<option value="SQLITE:${d.dataset_key}">SQLite • ${d.name} (${d.bar_count.toLocaleString('en-IN')} bars, VIX ${d.vix_mean})</option>`
          ).join('')}</optgroup>`
        : '';
      const customKeys = Object.keys(browserDbStore);
      const localOpts = customKeys.length
        ? `<optgroup label="Saved Browser Datasets">${customKeys.map((k) =>
            `<option value="LOCAL:${k}">${browserDbStore[k].meta.name} (${browserDbStore[k].bars.length} bars)</option>`
          ).join('')}</optgroup>`
        : '';

      dbSourceSel.innerHTML = sqlOpts + synthOpts + localOpts;
      if (prev && Array.from(dbSourceSel.options).some((o) => o.value === prev)) {
        dbSourceSel.value = prev;
      } else if (sqlCatalog.length) {
        dbSourceSel.value = `SQLITE:${sqlCatalog[0].dataset_key}`;
      }
    }

    async function refreshSqliteCatalog() {
      let loadedFromSqlite = false;
      if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        try {
          const res = await safeJsonFetch(`${apiBase()}/api/database/datasets`);
          sqlCatalog = res.datasets || [];
          if (dbBadge && res.stats) {
            dbBadge.textContent = `SQLite DB: ${res.stats.datasets} Sets • ${Number(res.stats.total_bars).toLocaleString('en-IN')} Bars (${res.stats.size_kb} KB)`;
          }
          loadedFromSqlite = true;
        } catch (_) {}
      }
      if (!loadedFromSqlite && TS.PRELOADED_DB) {
        const preCatalog = Object.values(TS.PRELOADED_DB).map((e) => e.dataset).filter(Boolean);
        if (preCatalog.length) {
          sqlCatalog = preCatalog;
          const totalBars = preCatalog.reduce((s, d) => s + (d.bar_count || 0), 0);
          if (dbBadge) dbBadge.textContent = `Market Archive DB: ${preCatalog.length} Sets • ${totalBars.toLocaleString('en-IN')} Bars`;
        }
      }
      rebuildSourceDropdown();
    }

    function resolveActiveDbSeries(symbol, sessionsCount) {
      const choice = (dbSourceSel && dbSourceSel.value) || 'SYNTH:ALL_WEATHER';
      if (choice.startsWith('SQLITE:')) {
        const key = choice.slice(7);
        if (sqlBarsCache[key]) return sqlBarsCache[key];
      }
      if (choice.startsWith('LOCAL:')) {
        const key = choice.slice(6);
        if (browserDbStore[key]) {
          const entry = browserDbStore[key];
          return { meta: entry.meta, bars: entry.bars, sessions: groupFlatBarsIntoSessions(entry.bars, symbol) };
        }
      }
      const regimeKey = choice.startsWith('SYNTH:') ? choice.slice(6) : 'ALL_WEATHER';
      const metaSpec = TS.INDICES[symbol] || TS.INDICES.NIFTY;
      const preset = TS.DB_REGIMES[regimeKey] || TS.DB_REGIMES.ALL_WEATHER;
      const baseVix = parseFloat(vixBaseIn && vixBaseIn.value) || preset.vixMean;
      const rho = parseFloat(vixRhoIn && vixRhoIn.value) || preset.rho;
      return TS.generateVixSpotDatabase({
        symbol,
        regime: regimeKey,
        sessions: sessionsCount,
        startSpot: metaSpec.defaultSpot,
        vixMean: baseVix,
        rho
      });
    }

    async function ensureSelectedSqliteLoaded() {
      const choice = (dbSourceSel && dbSourceSel.value) || '';
      if (!choice.startsWith('SQLITE:')) return;
      const key = choice.slice(7);
      if (sqlBarsCache[key]) return;

      const arch = TS.PRELOADED_DB && TS.PRELOADED_DB[key];
      if (arch && Array.isArray(arch.rows) && arch.rows.length) {
        const flat = arch.rows.map((r) => ({
          time: r[0],
          ts: r[0],
          trade_date: r[1],
          day_of_week: r[2],
          dte: r[3],
          open: r[4],
          high: r[5],
          low: r[6],
          close: r[7],
          india_vix: r[8],
          label: `${r[1]} (${r[2]})`
        }));
        sqlBarsCache[key] = {
          meta: arch.dataset,
          bars: flat,
          sessions: groupFlatBarsIntoSessions(flat, arch.dataset.symbol || 'NIFTY')
        };
        if (vixBaseIn && arch.dataset.vix_mean) vixBaseIn.value = arch.dataset.vix_mean;
        if (vixRhoIn && arch.dataset.rho) vixRhoIn.value = arch.dataset.rho;
        if (saveMsgEl) saveMsgEl.textContent = `Loaded ${flat.length.toLocaleString('en-IN')} Spot+VIX bars from Market DB (${arch.dataset.name}).`;
        return;
      }

      try {
        const res = await safeJsonFetch(`${apiBase()}/api/database/bars/${encodeURIComponent(key)}?limit=12000`);
        const flat = (res.bars || []).map((b) => ({ ...b, time: b.ts, label: `${b.trade_date} ${b.bar_time}` }));
        sqlBarsCache[key] = {
          meta: res.dataset,
          bars: flat,
          sessions: groupFlatBarsIntoSessions(flat, res.dataset.symbol || 'NIFTY')
        };
        if (vixBaseIn && res.dataset.vix_mean) vixBaseIn.value = res.dataset.vix_mean;
        if (vixRhoIn && res.dataset.rho) vixRhoIn.value = res.dataset.rho;
        if (saveMsgEl) saveMsgEl.textContent = `Loaded ${flat.length.toLocaleString('en-IN')} Spot+VIX bars from SQLite (${res.dataset.name}).`;
      } catch (_) {}
    }

    function syncModeUI() {
      const isOpt = modeSel && modeSel.value === 'options';
      if (indGroup) indGroup.style.display = isOpt ? 'none' : 'contents';
      if (optGroup) optGroup.style.display = isOpt ? 'contents' : 'none';
      if (dayBreakdownWrap) dayBreakdownWrap.style.display = isOpt ? 'block' : 'none';
      if (isOpt && optSummary) {
        const strat = activeOptionsConfig || (TS.getActiveOptionsStrategy ? TS.getActiveOptionsStrategy() : null);
        if (strat) {
          optSummary.innerHTML = `<strong>${strat.name}</strong> (${strat.underlying} • ${strat.legs.length} Legs • Est Margin ${TS.formatINR(strat.estMargin || 150000)} • SqOff: ${strat.sq_off_mode})`;
        }
      }
    }

    function syncStrategyLabels() {
      const s = strategySel.value;
      if (s === 'ema') {
        p1Label.textContent = 'Fast EMA Period';
        p2Label.textContent = 'Slow EMA Period';
        p1Input.value = p1Input.value || 9;
        p2Input.value = p2Input.value || 21;
      } else if (s === 'supertrend') {
        p1Label.textContent = 'ATR Period';
        p2Label.textContent = 'Multiplier (x2)';
        p1Input.value = 10;
        p2Input.value = 6;
      } else if (s === 'rsi') {
        p1Label.textContent = 'RSI Oversold (<)';
        p2Label.textContent = 'RSI Overbought (>)';
        p1Input.value = 32;
        p2Input.value = 68;
      } else {
        p1Label.textContent = 'ORB Minutes (fixed 15m)';
        p2Label.textContent = 'Max EOD Bar';
      }
    }

    function initChartsIfNeeded() {
      if (!candleChart && window.LightweightCharts) {
        candleChart = LightweightCharts.createChart(candleEl, {
          layout: { background: { color: '#FFFFFF' }, textColor: '#334155' },
          grid: { vertLines: { color: '#F1F5F9' }, horzLines: { color: '#F1F5F9' } },
          rightPriceScale: { borderColor: '#DCE2EC' },
          timeScale: { borderColor: '#DCE2EC', timeVisible: true },
          width: candleEl.clientWidth || 680,
          height: 280
        });
        candleSeries = candleChart.addSeries(LightweightCharts.CandlestickSeries, {
          upColor: '#0F766E',
          downColor: '#B91C1C',
          borderVisible: false,
          wickUpColor: '#0F766E',
          wickDownColor: '#B91C1C'
        });
        markerPlugin = LightweightCharts.createSeriesMarkers(candleSeries, []);
        overlay1 = candleChart.addSeries(LightweightCharts.LineSeries, { color: '#1E3A8A', lineWidth: 1.8 });
        overlay2 = candleChart.addSeries(LightweightCharts.LineSeries, { color: '#D97706', lineWidth: 1.8 });

        equityChart = LightweightCharts.createChart(equityEl, {
          layout: { background: { color: '#FFFFFF' }, textColor: '#334155' },
          grid: { vertLines: { color: '#F1F5F9' }, horzLines: { color: '#F1F5F9' } },
          rightPriceScale: { borderColor: '#DCE2EC' },
          timeScale: { borderColor: '#DCE2EC', timeVisible: true },
          width: equityEl.clientWidth || 680,
          height: 185
        });
        equitySeries = equityChart.addSeries(LightweightCharts.AreaSeries, {
          lineColor: '#1E3A8A',
          topColor: 'rgba(30, 58, 138, 0.22)',
          bottomColor: 'rgba(30, 58, 138, 0.02)',
          lineWidth: 2
        });

        if (ddEl) {
          ddChart = LightweightCharts.createChart(ddEl, {
            layout: { background: { color: '#FFFFFF' }, textColor: '#334155' },
            grid: { vertLines: { color: '#F1F5F9' }, horzLines: { color: '#F1F5F9' } },
            rightPriceScale: { borderColor: '#DCE2EC' },
            timeScale: { borderColor: '#DCE2EC', timeVisible: true },
            width: ddEl.clientWidth || 680,
            height: 135
          });
          ddSeries = ddChart.addSeries(LightweightCharts.AreaSeries, {
            lineColor: '#B91C1C',
            topColor: 'rgba(185, 28, 28, 0.04)',
            bottomColor: 'rgba(185, 28, 28, 0.22)',
            lineWidth: 1.8
          });
        }

        if (vixEl) {
          vixChart = LightweightCharts.createChart(vixEl, {
            layout: { background: { color: '#FFFFFF' }, textColor: '#334155' },
            grid: { vertLines: { color: '#F1F5F9' }, horzLines: { color: '#F1F5F9' } },
            rightPriceScale: { borderColor: '#DCE2EC' },
            timeScale: { borderColor: '#DCE2EC', timeVisible: true },
            width: vixEl.clientWidth || 680,
            height: 125
          });
          vixSeries = vixChart.addSeries(LightweightCharts.LineSeries, {
            color: '#B45309',
            lineWidth: 2
          });
        }
      }
    }

    function renderComparison() {
      if (!comparePanel || !compareBody || !variantA || !lastResult) return;
      comparePanel.style.display = 'block';
      const a = variantA.metrics;
      const b = lastResult.metrics;
      const rows = [
        ['Net P&L', TS.formatSignedINR(a.netPnl), TS.formatSignedINR(b.netPnl), TS.formatSignedINR(b.netPnl - a.netPnl)],
        ['ROI on Margin %', `${a.roiMarginPct.toFixed(1)}%`, `${b.roiMarginPct.toFixed(1)}%`, `${(b.roiMarginPct - a.roiMarginPct) >= 0 ? '+' : ''}${(b.roiMarginPct - a.roiMarginPct).toFixed(1)}%`],
        ['Win Rate %', `${a.winRate.toFixed(1)}%`, `${b.winRate.toFixed(1)}%`, `${(b.winRate - a.winRate) >= 0 ? '+' : ''}${(b.winRate - a.winRate).toFixed(1)}%`],
        ['Max Drawdown', TS.formatINR(-a.maxDd), TS.formatINR(-b.maxDd), TS.formatSignedINR(a.maxDd - b.maxDd)],
        ['Return / MDD', a.calmarRatio.toFixed(2), b.calmarRatio.toFixed(2), `${(b.calmarRatio - a.calmarRatio) >= 0 ? '+' : ''}${(b.calmarRatio - a.calmarRatio).toFixed(2)}`]
      ];
      compareBody.innerHTML = rows.map((r) => `
        <tr>
          <td><strong>${r[0]}</strong></td>
          <td class="num">${r[1]}</td>
          <td class="num">${r[2]}</td>
          <td class="num"><strong>${r[3]}</strong></td>
        </tr>
      `).join('');
    }

    function renderResults(res, chartBars) {
      lastResult = res;
      const m = res.metrics;

      kpiPnl.textContent = TS.formatSignedINR(m.netPnl);
      kpiPnl.className = 'kpi-val ' + (m.netPnl >= 0 ? 'val-bull' : 'val-bear');
      if (kpiRoi) {
        kpiRoi.textContent = `${m.roiMarginPct >= 0 ? '+' : ''}${m.roiMarginPct.toFixed(1)}%`;
        kpiRoi.className = 'kpi-val ' + (m.roiMarginPct >= 0 ? 'val-bull' : 'val-bear');
      }
      kpiWin.textContent = `${m.winRate.toFixed(1)}% (${m.totalTrades})`;
      kpiPf.textContent = m.profitFactor.toFixed(2);
      kpiDd.textContent = `-${TS.formatINR(m.maxDd)} (${m.maxDdPct.toFixed(1)}%)`;
      kpiDd.className = 'kpi-val val-bear';
      kpiExp.textContent = TS.formatSignedINR(m.expectancy);
      kpiExp.className = 'kpi-val ' + (m.expectancy >= 0 ? 'val-bull' : 'val-bear');

      if (kpiCalmar) kpiCalmar.textContent = m.calmarRatio.toFixed(2);
      if (kpiStreak) kpiStreak.textContent = `${m.maxWinStreak}W / ${m.maxLossStreak}L`;
      if (kpiBestWorst) kpiBestWorst.textContent = `${TS.formatSignedINR(m.bestDay)} / ${TS.formatSignedINR(m.worstDay)}`;
      if (kpiAvg) kpiAvg.textContent = `${TS.formatINR(m.avgWin)} / ${TS.formatINR(m.avgLoss)}`;

      if (vixSummaryEl && res.vixSummary) {
        const vs = res.vixSummary;
        vixSummaryEl.innerHTML = `<span><strong>DB:</strong> ${vs.label}</span><span><strong>India VIX Avg:</strong> ${vs.mean.toFixed(2)} (Min ${vs.min.toFixed(1)} – Max ${vs.max.toFixed(1)}) • ρ ${vs.rho}</span>`;
      }

      if (dayBreakdownBody && res.dayStats) {
        dayBreakdownBody.innerHTML = res.dayStats.map((d) => {
          const wr = d.count ? ((d.wins / d.count) * 100).toFixed(0) : '0';
          const avg = d.count ? d.netPnl / d.count : 0;
          return `
            <tr>
              <td><strong>${d.day}</strong></td>
              <td class="num">${d.count}</td>
              <td class="num">${wr}%</td>
              <td class="num ${d.netPnl >= 0 ? 'val-bull' : 'val-bear'}">${TS.formatSignedINR(d.netPnl)}</td>
              <td class="num ${avg >= 0 ? 'val-bull' : 'val-bear'}">${TS.formatSignedINR(avg)}</td>
            </tr>
          `;
        }).join('');
      }

      if (monthlyBody && res.monthlyStats) {
        monthlyBody.innerHTML = res.monthlyStats.map((mo) => `
          <tr>
            <td><strong>${mo.month}</strong></td>
            <td class="num">${mo.count}</td>
            <td class="num">${mo.count ? ((mo.wins / mo.count) * 100).toFixed(0) : 0}%</td>
            <td class="num ${mo.netPnl >= 0 ? 'val-bull' : 'val-bear'}">${TS.formatSignedINR(mo.netPnl)}</td>
            <td class="num ${mo.roiPct >= 0 ? 'val-bull' : 'val-bear'}">${mo.roiPct >= 0 ? '+' : ''}${mo.roiPct.toFixed(1)}%</td>
          </tr>
        `).join('') || '<tr><td colspan="5" style="text-align:center;color:#64748B;">Run Options Backtest to inspect monthly breakdown.</td></tr>';
      }

      initChartsIfNeeded();
      if (candleSeries && chartBars && chartBars.length) {
        candleSeries.setData(chartBars.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })));
        if (res.fastLine && res.slowLine) {
          overlay1.setData(chartBars.map((b, i) => res.fastLine[i] !== null ? { time: b.time, value: res.fastLine[i] } : null).filter(Boolean));
          overlay2.setData(chartBars.map((b, i) => res.slowLine[i] !== null ? { time: b.time, value: res.slowLine[i] } : null).filter(Boolean));
        } else if (res.stLine) {
          overlay1.setData(chartBars.map((b, i) => res.stLine[i] !== null ? { time: b.time, value: res.stLine[i] } : null).filter(Boolean));
          overlay2.setData([]);
        } else {
          overlay1.setData([]);
          overlay2.setData([]);
        }

        const markers = [];
        if (res.mode === 'indicators') {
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
        }
        if (markerPlugin) markerPlugin.setMarkers(markers);
        candleChart.timeScale().fitContent();
      }

      if (equitySeries && res.equityCurve.length) {
        equitySeries.setData(res.equityCurve);
        equityChart.timeScale().fitContent();
      }
      if (ddSeries && res.ddCurve && res.ddCurve.length) {
        ddSeries.setData(res.ddCurve);
        ddChart.timeScale().fitContent();
      }
      if (vixSeries && res.vixCurve && res.vixCurve.length) {
        vixSeries.setData(res.vixCurve);
        vixChart.timeScale().fitContent();
      }

      ledgerBody.innerHTML = res.trades.slice(-100).reverse().map((t, i) => `
        <tr>
          <td>${res.trades.length - i}</td>
          <td><span class="badge-tag ${t.netPnl >= 0 ? 'buy' : 'sell'}">${t.side}</span></td>
          <td class="mono">${t.entryLabel}</td>
          <td class="num">${t.entryPrice.toFixed(1)}</td>
          <td class="num">${t.exitPrice.toFixed(1)}</td>
          <td>${t.reason}</td>
          <td class="num">${TS.formatINR(t.charges)}</td>
          <td class="num ${t.netPnl >= 0 ? 'val-bull' : 'val-bear'}">${TS.formatSignedINR(t.netPnl)}</td>
        </tr>
      `).join('') || '<tr><td colspan="8" style="text-align:center;color:#64748B;">No trades triggered under these parameters.</td></tr>';

      exportBtn.disabled = res.trades.length === 0;
      if (variantA) renderComparison();
    }

    async function executeBacktest() {
      syncModeUI();
      await ensureSelectedSqliteLoaded();

      if (modeSel && modeSel.value === 'options') {
        const strat = activeOptionsConfig || (TS.getActiveOptionsStrategy ? TS.getActiveOptionsStrategy() : null);
        if (!strat) return;
        const sessions = Math.max(10, parseInt(optSessionsSel && optSessionsSel.value, 10) || 30);
        const cap = Math.max(50000, parseFloat(capitalInput.value) || 500000);
        const dbSeries = resolveActiveDbSeries(strat.underlying, sessions);
        const res = runMultiLegOptionsBacktest(strat, sessions, cap, chargesCheck.checked, dbSeries);
        renderResults(res, res.spotBars);
        return;
      }

      let bars;
      let dbLabel = 'Built-in Preset';
      if (customBars && customBars.length) {
        bars = customBars;
        dbLabel = 'Uploaded CSV';
      } else if (datasetSel.value === 'ACTIVE_DB') {
        const dbSeries = resolveActiveDbSeries('NIFTY', 30);
        bars = dbSeries.bars.slice(-1200);
        dbLabel = dbSeries.meta.name;
      } else {
        const ds = TS.getBuiltInDataset(datasetSel.value);
        bars = ds.bars;
        dbLabel = ds.meta.label;
      }

      const res = runStrategyEngine(bars, {
        strategy: strategySel.value,
        param1: Math.max(2, parseInt(p1Input.value, 10) || 9),
        param2: Math.max(3, parseInt(p2Input.value, 10) || 21),
        qty: Math.max(1, parseInt(qtyInput.value, 10) || 65),
        capital: Math.max(50000, parseFloat(capitalInput.value) || 500000),
        sl: Math.max(0, parseFloat(slInput.value) || 0),
        tp: Math.max(0, parseFloat(tpInput.value) || 0),
        slippage: 0.75,
        applyCharges: chargesCheck.checked,
        dbLabel,
        rho: parseFloat(vixRhoIn && vixRhoIn.value) || -0.68
      });
      renderResults(res, bars);
    }

    TS.runOptionsStrategyBacktest = function (strat) {
      activeOptionsConfig = strat;
      if (modeSel) modeSel.value = 'options';
      executeBacktest();
    };

    if (dbGenToggle && dbGenBox) {
      dbGenToggle.addEventListener('click', () => {
        const open = dbGenBox.style.display !== 'none';
        dbGenBox.style.display = open ? 'none' : 'block';
      });
    }

    if (dbSourceSel) {
      dbSourceSel.addEventListener('change', () => {
        const val = dbSourceSel.value;
        if (val.startsWith('SYNTH:')) {
          const preset = TS.DB_REGIMES[val.slice(6)];
          if (preset) {
            if (vixBaseIn) vixBaseIn.value = preset.vixMean;
            if (vixRhoIn) vixRhoIn.value = preset.rho;
          }
        }
        customBars = null;
        executeBacktest();
      });
    }
    if (vixBaseIn) vixBaseIn.addEventListener('change', executeBacktest);
    if (vixRhoIn) vixRhoIn.addEventListener('change', executeBacktest);

    if (dbGenSaveBtn) {
      dbGenSaveBtn.addEventListener('click', async () => {
        const name = (dbGenNameIn && dbGenNameIn.value.trim()) || 'Custom VIX Regime';
        const regime = (dbGenRegimeSel && dbGenRegimeSel.value) || 'CRASH_SPIKE';
        const sessions = Math.max(15, Math.min(250, parseInt(dbGenSessionsIn && dbGenSessionsIn.value, 10) || 90));
        const strat = TS.getActiveOptionsStrategy ? TS.getActiveOptionsStrategy() : { underlying: 'NIFTY', spot: 25500 };
        const key = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 32);
        const preset = TS.DB_REGIMES[regime] || TS.DB_REGIMES.ALL_WEATHER;
        const vixMean = parseFloat(vixBaseIn && vixBaseIn.value) || preset.vixMean;
        const rho = parseFloat(vixRhoIn && vixRhoIn.value) || preset.rho;

        if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
          try {
            const res = await safeJsonFetch(`${apiBase()}/api/database/generate`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                dataset_key: key,
                name,
                symbol: strat.underlying || 'NIFTY',
                sessions,
                start_spot: strat.spot || 25500,
                vix_mean: vixMean,
                vix_vol: preset.vixVol,
                rho,
                regime,
                seed: Math.floor(Date.now() % 1000000)
              })
            });
            await refreshSqliteCatalog();
            if (dbSourceSel) dbSourceSel.value = `SQLITE:${res.dataset.dataset_key}`;
            delete sqlBarsCache[res.dataset.dataset_key];
            await executeBacktest();
            return;
          } catch (_) {}
        }

        const synth = TS.generateVixSpotDatabase({
          symbol: strat.underlying || 'NIFTY',
          regime,
          sessions,
          startSpot: strat.spot || 25500,
          vixMean,
          rho,
          seed: Math.floor(Date.now() % 1000000)
        });
        synth.meta.dataset_key = key;
        synth.meta.name = name;
        browserDbStore[key] = { meta: synth.meta, bars: synth.bars };
        try { localStorage.setItem(BROWSER_DB_KEY, JSON.stringify(browserDbStore)); } catch (_) {}
        rebuildSourceDropdown();
        if (dbSourceSel) dbSourceSel.value = `LOCAL:${key}`;
        if (saveMsgEl) saveMsgEl.textContent = `Generated "${name}" (${synth.bars.length.toLocaleString('en-IN')} Spot+VIX bars) & saved to Browser DB.`;
        await executeBacktest();
      });
    }

    if (dbCsvFileIn) {
      dbCsvFileIn.addEventListener('change', async () => {
        const f = dbCsvFileIn.files && dbCsvFileIn.files[0];
        if (!f) return;
        const rawText = await f.text();
        const name = f.name.replace(/\.csv$/i, '');
        const key = 'CSV_' + name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 26);

        if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
          try {
            const res = await safeJsonFetch(`${apiBase()}/api/database/import-csv`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                dataset_key: key,
                name,
                symbol: 'NIFTY',
                csv_text: rawText,
                default_vix: parseFloat(vixBaseIn && vixBaseIn.value) || 14.5
              })
            });
            await refreshSqliteCatalog();
            if (dbSourceSel) dbSourceSel.value = `SQLITE:${res.dataset.dataset_key}`;
            delete sqlBarsCache[res.dataset.dataset_key];
            await executeBacktest();
            dbCsvFileIn.value = '';
            return;
          } catch (_) {}
        }

        const parsedRows = TS.parseCsvLines(rawText);
        const defVix = parseFloat(vixBaseIn && vixBaseIn.value) || 14.5;
        const parsedBars = TS.parseOhlcvCsv(rawText).map((b, idx) => ({
          ...b,
          india_vix: parseFloat((parsedRows[idx] && (parsedRows[idx].india_vix || parsedRows[idx].vix)) || defVix)
        }));
        if (parsedBars.length >= 5) {
          browserDbStore[key] = { meta: { dataset_key: key, name, symbol: 'CUSTOM', rho: -0.68 }, bars: parsedBars };
          try { localStorage.setItem(BROWSER_DB_KEY, JSON.stringify(browserDbStore)); } catch (_) {}
          rebuildSourceDropdown();
          if (dbSourceSel) dbSourceSel.value = `LOCAL:${key}`;
          if (saveMsgEl) saveMsgEl.textContent = `Imported ${parsedBars.length} Spot+VIX rows from CSV into Browser DB.`;
          await executeBacktest();
        }
        dbCsvFileIn.value = '';
      });
    }

    if (dbExportCsvBtn) {
      dbExportCsvBtn.addEventListener('click', () => {
        const bars = (lastResult && lastResult.barsUsed && lastResult.barsUsed.length)
          ? lastResult.barsUsed
          : resolveActiveDbSeries('NIFTY', 30).bars;
        const lines = ['DateTime,Day,DTE,Open,High,Low,Close,IndiaVIX'];
        bars.forEach((b) => {
          lines.push(`${b.label || b.trade_date || b.time},${b.day_of_week || 'Mon'},${b.dte ?? 0},${b.open},${b.high},${b.low},${b.close},${b.india_vix ?? 14.8}`);
        });
        const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'tradesim-spot-vix-database.csv';
        a.click();
      });
    }

    if (modeSel) {
      modeSel.addEventListener('change', () => {
        if (modeSel.value === 'options' && TS.getActiveOptionsStrategy) {
          activeOptionsConfig = TS.getActiveOptionsStrategy();
        }
        executeBacktest();
      });
    }
    if (optSessionsSel) optSessionsSel.addEventListener('change', executeBacktest);

    if (saveCompareBtn) {
      saveCompareBtn.addEventListener('click', () => {
        if (!lastResult) return;
        variantA = { name: lastResult.strategyName, metrics: { ...lastResult.metrics } };
        renderComparison();
        if (saveMsgEl) saveMsgEl.textContent = `Pinned "${variantA.name}" as Variant A. Modify parameters & re-run to compare deltas!`;
      });
    }

    if (saveRunBtn) {
      saveRunBtn.addEventListener('click', async () => {
        if (!lastResult) return;
        try {
          const d = await safeJsonFetch(`${apiBase()}/api/backtests/save`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              strategy_name: lastResult.strategyName || strategySel.value.toUpperCase(),
              underlying: lastResult.underlying || datasetSel.value,
              sessions: lastResult.sessions || lastResult.metrics.totalTrades,
              net_pnl: lastResult.metrics.netPnl,
              win_rate: lastResult.metrics.winRate,
              max_dd: lastResult.metrics.maxDd,
              summary_json: JSON.stringify(lastResult.dayStats || [])
            })
          });
          if (saveMsgEl) saveMsgEl.textContent = `Saved Backtest Run #${d.id} to SQLite database.`;
        } catch (err) {
          if (saveMsgEl) saveMsgEl.textContent = 'Connect Trade Socket Bridge on Tab 6 to persist backtests to SQLite.';
        }
      });
    }

    csvInput.addEventListener('change', async () => {
      const f = csvInput.files && csvInput.files[0];
      if (!f) return;
      const text = await f.text();
      const parsed = TS.parseOhlcvCsv(text);
      if (parsed.length >= 20) {
        customBars = parsed;
        if (modeSel) modeSel.value = 'indicators';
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
        rows.push(`${t.side},"${t.entryLabel}",${t.entryPrice},"${t.exitLabel}",${t.exitPrice},"${t.reason}",${t.charges.toFixed(2)},${t.netPnl.toFixed(2)}`);
      });
      const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'tradesim-backtest-ledger.csv';
      a.click();
    });

    window.addEventListener('resize', () => {
      if (candleChart && candleEl.clientWidth) {
        candleChart.applyOptions({ width: candleEl.clientWidth, height: 280 });
        candleChart.timeScale().fitContent();
      }
      if (equityChart && equityEl.clientWidth) {
        equityChart.applyOptions({ width: equityEl.clientWidth, height: 185 });
        equityChart.timeScale().fitContent();
      }
      if (ddChart && ddEl && ddEl.clientWidth) {
        ddChart.applyOptions({ width: ddEl.clientWidth, height: 135 });
        ddChart.timeScale().fitContent();
      }
      if (vixChart && vixEl && vixEl.clientWidth) {
        vixChart.applyOptions({ width: vixEl.clientWidth, height: 125 });
        vixChart.timeScale().fitContent();
      }
    });

    syncStrategyLabels();
    refreshSqliteCatalog().then(() => executeBacktest());
  };
})(window.TradeSim);
