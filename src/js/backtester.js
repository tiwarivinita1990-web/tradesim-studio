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
      mode: 'indicators',
      trades,
      equityCurve,
      fastLine,
      slowLine,
      stLine: stData ? stData.values : null,
      dayStats: [],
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

  function runMultiLegOptionsBacktest(strat, sessionsCount, startingCapital, applyCharges) {
    const meta = TS.INDICES[strat.underlying] || TS.INDICES.NIFTY;
    const spotBase = Math.max(100, Number(strat.spot) || meta.defaultSpot);
    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    const dayStatsMap = {
      Mon: { day: 'Mon', count: 0, wins: 0, netPnl: 0 },
      Tue: { day: 'Tue', count: 0, wins: 0, netPnl: 0 },
      Wed: { day: 'Wed', count: 0, wins: 0, netPnl: 0 },
      Thu: { day: 'Thu', count: 0, wins: 0, netPnl: 0 },
      Fri: { day: 'Fri', count: 0, wins: 0, netPnl: 0 }
    };

    const seededRand = (function (seedInit) {
      let s = seedInit;
      return function () {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
      };
    })(Math.round(spotBase) + strat.legs.length * 131 + sessionsCount * 17);

    const trades = [];
    const equityCurve = [];
    const spotBars = [];
    let capital = startingCapital;
    let peak = capital;
    let maxDd = 0;
    let maxDdPct = 0;
    let totalCharges = 0;
    let spot = spotBase;
    const startUnix = Math.floor(Date.UTC(2026, 9, 12, 9, 15) / 1000);

    for (let sIdx = 0; sIdx < sessionsCount; sIdx++) {
      const dayName = weekdays[sIdx % 5];
      const dayDte = Math.max(0.4, 4 - (sIdx % 5) + 0.5);
      const dayIv = Math.max(8, meta.defaultIv + (strat.ivShift || 0) + (seededRand() - 0.5) * 3.5);
      const gapPct = (seededRand() - 0.49) * 0.0085;
      spot = spot * (1 + gapPct);

      const sessionStart = spot;
      let sessionHigh = spot;
      let sessionLow = spot;
      const openUnix = startUnix + sIdx * 86400;

      // Resolve option strikes cleanly at 09:20 Entry Time
      const openLegs = strat.legs.map((l, idx) => {
        const res = TS.resolveStrikeForLeg(spot, meta.strikeStep, dayIv, dayDte, {
          type: l.type,
          strikeMode: l.strike_mode || 'ATM',
          strikeOffset: l.strike_offset || 0,
          targetPremium: l.target_premium || 100,
          targetDelta: l.target_delta || 0.25
        });
        const entryPx = res.price;
        return {
          idx,
          side: l.side,
          type: l.type,
          strike: res.strike,
          qty: (l.lots || 1) * meta.lotSize,
          entryPx,
          bestFav: entryPx,
          slPct: Number(l.sl_pct) || 0,
          tpPct: Number(l.tp_pct) || 0,
          trailPct: Number(l.trail_pct) || 0,
          reentryRem: Number(l.reentry_max) || 0,
          slPx: l.sl_pct > 0 ? (l.side === 'BUY' ? entryPx * (1 - l.sl_pct / 100) : entryPx * (1 + l.sl_pct / 100)) : null,
          tpPx: l.tp_pct > 0 ? (l.side === 'BUY' ? entryPx * (1 + l.tp_pct / 100) : entryPx * (1 - l.tp_pct / 100)) : null,
          status: 'OPEN',
          exitPx: entryPx,
          exitReason: 'EOD',
          realizedLegPnl: 0,
          charges: 0
        };
      });

      const regimeDrift = (seededRand() - 0.50) * 0.0011;
      const volScale = (dayIv / 100) / Math.sqrt(252 * 48);
      let dayClosedReason = '15:15 EOD';

      // Simulate 40 intraday intervals (approx 09:20 -> 15:15)
      for (let bar = 1; bar <= 40; bar++) {
        const ret = regimeDrift + (seededRand() - 0.5) * 2.2 * volScale;
        spot = spot * (1 + ret);
        sessionHigh = Math.max(sessionHigh, spot);
        sessionLow = Math.min(sessionLow, spot);

        const barDte = Math.max(0.05, dayDte - (bar / 40) * 0.85);
        const barIv = dayIv * (1 - (bar / 40) * 0.06);
        let runningDayOpenPnl = 0;
        let runningDayClosedPnl = 0;

        openLegs.forEach((leg) => {
          runningDayClosedPnl += leg.realizedLegPnl;
          if (leg.status !== 'OPEN') return;

          const bs = TS.bsPriceAndGreeks(spot, leg.strike, barDte / 365, 0.07, barIv / 100, leg.type);
          const ltp = Math.max(0.5, Number(bs.price.toFixed(1)));

          // Trailing SL ratchet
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
            const buyPx = leg.side === 'BUY' ? leg.entryPx : ltp;
            const sellPx = leg.side === 'BUY' ? ltp : leg.entryPx;
            const ch = applyCharges ? TS.computeIndiaCharges('options', buyPx, sellPx, leg.qty, 20) : {
              totalCharges: 0,
              netPnl: (sellPx - buyPx) * leg.qty
            };
            leg.realizedLegPnl += ch.netPnl;
            leg.charges += ch.totalCharges;
            leg.exitPx = ltp;
            leg.exitReason = hit;

            if (hit === 'Leg SL' && strat.sl_to_cost_other_leg) {
              openLegs.forEach((other) => {
                if (other !== leg && other.status === 'OPEN') {
                  other.slPx = other.entryPx;
                }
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
        const ovSl = Number(strat.overall_sl) || 0;
        const ovTp = Number(strat.overall_tp) || 0;
        if ((ovSl > 0 && totalDayPnl <= -ovSl) || (ovTp > 0 && totalDayPnl >= ovTp)) {
          dayClosedReason = totalDayPnl <= -ovSl ? 'Overall Max Loss' : 'Overall Target Hit';
          openLegs.forEach((leg) => {
            if (leg.status !== 'OPEN') return;
            const bs = TS.bsPriceAndGreeks(spot, leg.strike, barDte / 365, 0.07, barIv / 100, leg.type);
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
            leg.exitReason = dayClosedReason;
            leg.status = 'CLOSED';
          });
          break;
        }
      }

      // Close remaining EOD legs at 15:15
      const endDte = Math.max(0.03, dayDte - 0.85);
      openLegs.forEach((leg) => {
        if (leg.status !== 'OPEN') return;
        const bs = TS.bsPriceAndGreeks(spot, leg.strike, endDte / 365, 0.07, dayIv / 100, leg.type);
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
        leg.status = 'CLOSED';
      });

      const dayNetPnl = openLegs.reduce((s, l) => s + l.realizedLegPnl, 0);
      const dayCharges = openLegs.reduce((s, l) => s + l.charges, 0);
      capital += dayNetPnl;
      totalCharges += dayCharges;

      if (capital > peak) peak = capital;
      const dd = peak - capital;
      const ddPct = peak > 0 ? (dd / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;
      if (ddPct > maxDdPct) maxDdPct = ddPct;

      const ds = dayStatsMap[dayName];
      ds.count += 1;
      if (dayNetPnl > 0) ds.wins += 1;
      ds.netPnl += dayNetPnl;

      const strikesLabel = openLegs.map((l) => `${l.side[0]} ${l.strike}${l.type}`).join(' / ');
      const avgEntry = openLegs.reduce((s, l) => s + l.entryPx, 0) / Math.max(1, openLegs.length);
      const avgExit = openLegs.reduce((s, l) => s + l.exitPx, 0) / Math.max(1, openLegs.length);
      const exitTags = Array.from(new Set(openLegs.map((l) => l.exitReason))).join(', ');

      spotBars.push({
        time: openUnix,
        open: Number(sessionStart.toFixed(1)),
        high: Number(sessionHigh.toFixed(1)),
        low: Number(sessionLow.toFixed(1)),
        close: Number(spot.toFixed(1))
      });
      equityCurve.push({ time: openUnix, value: Number(capital.toFixed(2)) });

      trades.push({
        side: openLegs.length + 'L OPT',
        entryLabel: `${dayName} #${sIdx + 1}`,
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

    const wins = trades.filter((t) => t.netPnl > 0);
    const losses = trades.filter((t) => t.netPnl <= 0);
    const grossWin = wins.reduce((s, t) => s + t.netPnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.netPnl, 0));
    const netPnl = capital - startingCapital;

    return {
      mode: 'options',
      strategyName: strat.name,
      underlying: strat.underlying,
      sessions: sessionsCount,
      trades,
      spotBars,
      equityCurve,
      dayStats: Object.values(dayStatsMap),
      metrics: {
        netPnl,
        winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
        profitFactor: grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? 9.99 : 0),
        maxDd,
        maxDdPct,
        expectancy: trades.length ? netPnl / trades.length : 0,
        totalTrades: trades.length,
        totalCharges
      }
    };
  }

  TS.initBacktester = function () {
    const root = document.getElementById('panel-backtest');
    if (!root) return;

    const modeSel = document.getElementById('bt-mode');
    const indGroup = document.getElementById('bt-ind-controls');
    const optGroup = document.getElementById('bt-opt-controls');
    const optSummary = document.getElementById('bt-opt-summary');
    const optSessionsSel = document.getElementById('bt-opt-sessions');
    const saveRunBtn = document.getElementById('bt-save-run-btn');
    const saveMsgEl = document.getElementById('bt-save-msg');
    const dayBreakdownWrap = document.getElementById('bt-day-breakdown-wrap');
    const dayBreakdownBody = document.getElementById('bt-day-breakdown-body');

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
    let activeOptionsConfig = null;
    let candleChart = null, candleSeries = null, markerPlugin = null, overlay1 = null, overlay2 = null;
    let equityChart = null, equitySeries = null;

    function syncModeUI() {
      const isOpt = modeSel && modeSel.value === 'options';
      if (indGroup) indGroup.style.display = isOpt ? 'none' : 'contents';
      if (optGroup) optGroup.style.display = isOpt ? 'contents' : 'none';
      if (dayBreakdownWrap) dayBreakdownWrap.style.display = isOpt ? 'block' : 'none';
      if (isOpt && optSummary) {
        const strat = activeOptionsConfig || (TS.getActiveOptionsStrategy ? TS.getActiveOptionsStrategy() : null);
        if (strat) {
          optSummary.innerHTML = `<strong>${strat.name}</strong> (${strat.underlying} • ${strat.legs.length} Legs • SL-to-Cost: ${strat.sl_to_cost_other_leg ? 'ON' : 'OFF'} • Ov. SL ₹${strat.overall_sl})`;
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
          height: 320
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
          height: 210
        });
        equitySeries = equityChart.addSeries(LightweightCharts.AreaSeries, {
          lineColor: '#1E3A8A',
          topColor: 'rgba(30, 58, 138, 0.22)',
          bottomColor: 'rgba(30, 58, 138, 0.02)',
          lineWidth: 2
        });
      }
    }

    function renderResults(res, chartBars) {
      lastResult = res;
      const m = res.metrics;

      kpiPnl.textContent = TS.formatSignedINR(m.netPnl);
      kpiPnl.className = 'kpi-val ' + (m.netPnl >= 0 ? 'val-bull' : 'val-bear');
      kpiWin.textContent = `${m.winRate.toFixed(1)}% (${m.totalTrades})`;
      kpiPf.textContent = m.profitFactor.toFixed(2);
      kpiDd.textContent = `-${TS.formatINR(m.maxDd)} (${m.maxDdPct.toFixed(1)}%)`;
      kpiDd.className = 'kpi-val val-bear';
      kpiExp.textContent = TS.formatSignedINR(m.expectancy);
      kpiExp.className = 'kpi-val ' + (m.expectancy >= 0 ? 'val-bull' : 'val-bear');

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
    }

    function executeBacktest() {
      syncModeUI();
      if (modeSel && modeSel.value === 'options') {
        const strat = activeOptionsConfig || (TS.getActiveOptionsStrategy ? TS.getActiveOptionsStrategy() : null);
        if (!strat) return;
        const sessions = Math.max(10, parseInt(optSessionsSel && optSessionsSel.value, 10) || 30);
        const cap = Math.max(50000, parseFloat(capitalInput.value) || 500000);
        const res = runMultiLegOptionsBacktest(strat, sessions, cap, chargesCheck.checked);
        renderResults(res, res.spotBars);
        return;
      }

      const ds = TS.getBuiltInDataset(datasetSel.value);
      const bars = customBars || ds.bars;
      const res = runStrategyEngine(bars, {
        strategy: strategySel.value,
        param1: Math.max(2, parseInt(p1Input.value, 10) || 9),
        param2: Math.max(3, parseInt(p2Input.value, 10) || 21),
        qty: Math.max(1, parseInt(qtyInput.value, 10) || 65),
        capital: Math.max(50000, parseFloat(capitalInput.value) || 500000),
        sl: Math.max(0, parseFloat(slInput.value) || 0),
        tp: Math.max(0, parseFloat(tpInput.value) || 0),
        slippage: 0.75,
        applyCharges: chargesCheck.checked
      });
      renderResults(res, bars);
    }

    TS.runOptionsStrategyBacktest = function (strat) {
      activeOptionsConfig = strat;
      if (modeSel) modeSel.value = 'options';
      executeBacktest();
    };

    if (modeSel) {
      modeSel.addEventListener('change', () => {
        if (modeSel.value === 'options' && TS.getActiveOptionsStrategy) {
          activeOptionsConfig = TS.getActiveOptionsStrategy();
        }
        executeBacktest();
      });
    }
    if (optSessionsSel) optSessionsSel.addEventListener('change', executeBacktest);

    if (saveRunBtn) {
      saveRunBtn.addEventListener('click', async () => {
        if (!lastResult) return;
        const base = (document.getElementById('br-server-url')?.value || window.location.origin).replace(/\/$/, '');
        try {
          const r = await fetch(`${base}/api/backtests/save`, {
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
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const d = await r.json();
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
        rows.push(`${t.side},${t.entryLabel},${t.entryPrice},${t.exitLabel},${t.exitPrice},"${t.reason}",${t.charges.toFixed(2)},${t.netPnl.toFixed(2)}`);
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
