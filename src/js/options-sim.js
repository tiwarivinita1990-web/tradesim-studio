(function (TS) {
  function normPdf(x) {
    return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
  }

  // Abramowitz & Stegun standard normal CDF approximation
  function normCdf(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x) / Math.sqrt(2);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-ax * ax);
    return 0.5 * (1 + sign * y);
  }

  function bsPriceAndGreeks(S, K, TYears, r, sigma, type) {
    if (TYears <= 1e-5 || sigma <= 1e-5) {
      const intrinsic = type === 'CE' ? Math.max(0, S - K) : Math.max(0, K - S);
      const delta = type === 'CE' ? (S > K ? 1 : 0) : (S < K ? -1 : 0);
      return { price: intrinsic, delta, gamma: 0, thetaDaily: 0, vegaPerPct: 0 };
    }
    const sqrtT = Math.sqrt(TYears);
    const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * TYears) / (sigma * sqrtT);
    const d2 = d1 - sigma * sqrtT;
    const pdf1 = normPdf(d1);

    let price, delta, thetaAnnual;
    if (type === 'CE') {
      price = S * normCdf(d1) - K * Math.exp(-r * TYears) * normCdf(d2);
      delta = normCdf(d1);
      thetaAnnual = (-S * pdf1 * sigma) / (2 * sqrtT) - r * K * Math.exp(-r * TYears) * normCdf(d2);
    } else {
      price = K * Math.exp(-r * TYears) * normCdf(-d2) - S * normCdf(-d1);
      delta = normCdf(d1) - 1;
      thetaAnnual = (-S * pdf1 * sigma) / (2 * sqrtT) + r * K * Math.exp(-r * TYears) * normCdf(-d2);
    }
    const gamma = pdf1 / (S * sigma * sqrtT);
    const vegaPerPct = (S * pdf1 * sqrtT) / 100;
    const thetaDaily = thetaAnnual / 365;
    return { price, delta, gamma, thetaDaily, vegaPerPct };
  }

  function resolveStrikeForLeg(spot, step, ivPct, dteDays, leg) {
    const atm = Math.round(spot / step) * step;
    const T = Math.max(0.2, dteDays) / 365;
    const sigma = Math.max(0.05, ivPct / 100);
    let chosenStrike = atm;

    if (leg.strikeMode === 'PREMIUM') {
      const target = Math.max(5, Number(leg.targetPremium) || 100);
      let bestDiff = Infinity;
      for (let i = -22; i <= 22; i++) {
        const k = atm + i * step;
        if (k <= 0) continue;
        const p = bsPriceAndGreeks(spot, k, T, 0.07, sigma, leg.type).price;
        const diff = Math.abs(p - target);
        if (diff < bestDiff) {
          bestDiff = diff;
          chosenStrike = k;
        }
      }
    } else if (leg.strikeMode === 'DELTA') {
      const targetD = Math.min(0.95, Math.max(0.05, Number(leg.targetDelta) || 0.25));
      let bestDiff = Infinity;
      for (let i = -22; i <= 22; i++) {
        const k = atm + i * step;
        if (k <= 0) continue;
        const d = Math.abs(bsPriceAndGreeks(spot, k, T, 0.07, sigma, leg.type).delta);
        const diff = Math.abs(d - targetD);
        if (diff < bestDiff) {
          bestDiff = diff;
          chosenStrike = k;
        }
      }
    } else if (leg.strikeMode === 'ATM_PCT') {
      const pct = Number(leg.pctOffset) || 0;
      const rawK = spot * (1 + pct / 100);
      chosenStrike = Math.round(rawK / step) * step;
    } else if (leg.strikeMode === 'STRADDLE_WIDTH') {
      const ceAtm = bsPriceAndGreeks(spot, atm, T, 0.07, sigma, 'CE').price;
      const peAtm = bsPriceAndGreeks(spot, atm, T, 0.07, sigma, 'PE').price;
      const straddleWidth = ceAtm + peAtm;
      const mult = Number(leg.straddleMult) || 0;
      chosenStrike = Math.round((atm + mult * straddleWidth) / step) * step;
    } else {
      chosenStrike = atm + (Number(leg.strikeOffset) || 0);
    }

    const bs = bsPriceAndGreeks(spot, chosenStrike, T, 0.07, sigma, leg.type);
    return {
      strike: Math.round(chosenStrike),
      price: Math.max(1, Number(bs.price.toFixed(1))),
      delta: Number(bs.delta.toFixed(2)),
      thetaDaily: Number(bs.thetaDaily.toFixed(2))
    };
  }

  // Approximate SPAN + Exposure margin model with spread hedge relief (matching Indian broker margin rules)
  function estimateStrategyMargin(underlying, spot, legs) {
    const meta = TS.INDICES[underlying] || TS.INDICES.NIFTY;
    const lotVal = Math.max(500000, spot * meta.lotSize);
    const baseShortPerLot = Math.round(lotVal * 0.088); // ~₹1.45L on NIFTY (16.5L contract)
    let shortCeLots = 0, buyCeLots = 0, shortPeLots = 0, buyPeLots = 0;
    let buyCash = 0, sellCredit = 0;

    legs.forEach((l) => {
      const qty = (l.lots || 1) * meta.lotSize;
      const premVal = (l.entry || 0) * qty;
      if (l.side === 'SELL') {
        sellCredit += premVal;
        if (l.type === 'CE') shortCeLots += l.lots || 1;
        else shortPeLots += l.lots || 1;
      } else {
        buyCash += premVal;
        if (l.type === 'CE') buyCeLots += l.lots || 1;
        else buyPeLots += l.lots || 1;
      }
    });

    const hedgedCe = Math.min(shortCeLots, buyCeLots);
    const nakedCe = Math.max(0, shortCeLots - hedgedCe);
    const hedgedPe = Math.min(shortPeLots, buyPeLots);
    const nakedPe = Math.max(0, shortPeLots - hedgedPe);

    // Combined short straddle/strangle gets minor second-side hedge relief (~25%)
    const pairedShort = Math.min(nakedCe, nakedPe);
    const singleShort = Math.max(nakedCe, nakedPe) - pairedShort;

    const hedgedMargin = (hedgedCe + hedgedPe) * Math.round(baseShortPerLot * 0.34);
    const nakedMargin = pairedShort * Math.round(baseShortPerLot * 1.55) + singleShort * baseShortPerLot;
    const totalMargin = Math.max(buyCash, Math.round(hedgedMargin + nakedMargin + Math.max(0, buyCash - sellCredit)));

    return {
      totalMargin,
      netPremiumCashflow: Math.round(sellCredit - buyCash) // +ve Credit, -ve Debit
    };
  }

  TS.normCdf = normCdf;
  TS.bsPriceAndGreeks = bsPriceAndGreeks;
  TS.resolveStrikeForLeg = resolveStrikeForLeg;
  TS.estimateStrategyMargin = estimateStrategyMargin;

  const SAVED_STRATS_KEY = 'tradesim_saved_strategies_v2';

  TS.initOptionsSim = function () {
    const root = document.getElementById('panel-options');
    if (!root) return;

    const indexSel = document.getElementById('opt-index');
    const spotIn = document.getElementById('opt-spot');
    const dteSlider = document.getElementById('opt-dte');
    const ivSlider = document.getElementById('opt-iv-shift');
    const dteLabel = document.getElementById('opt-dte-val');
    const ivLabel = document.getElementById('opt-iv-val');
    const legsWrap = document.getElementById('opt-legs-wrap');
    const addLegBtn = document.getElementById('opt-add-leg');
    const canvas = document.getElementById('opt-payoff-canvas');

    const stratNameIn = document.getElementById('opt-strat-name');
    const entryTimeIn = document.getElementById('opt-entry-time');
    const exitTimeIn = document.getElementById('opt-exit-time');
    const overallSlIn = document.getElementById('opt-overall-sl');
    const overallTpIn = document.getElementById('opt-overall-tp');
    const sqOffModeSel = document.getElementById('opt-sqoff-mode');
    const lockTriggerIn = document.getElementById('opt-lock-trigger');
    const lockMinIn = document.getElementById('opt-lock-min');
    const slippageSel = document.getElementById('opt-slippage');
    const slToCostIn = document.getElementById('opt-sl-to-cost');

    const dayChecks = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => ({
      day: d,
      el: document.getElementById(`opt-day-${d.toLowerCase()}`)
    }));
    const expiryOnlyBtn = document.getElementById('opt-expiry-only-btn');

    const savedSel = document.getElementById('opt-saved-sel');
    const saveStratBtn = document.getElementById('opt-save-strat-btn');
    const exportJsonBtn = document.getElementById('opt-export-json-btn');
    const importJsonIn = document.getElementById('opt-import-json-in');

    const chainToggleBtn = document.getElementById('opt-chain-toggle');
    const chainDrawer = document.getElementById('opt-chain-drawer');
    const chainBody = document.getElementById('opt-chain-body');

    const toBacktestBtn = document.getElementById('opt-to-backtest-btn');
    const deployPaperBtn = document.getElementById('opt-deploy-paper-btn');
    const deployLiveBtn = document.getElementById('opt-deploy-live-btn');

    const kpiMaxProfit = document.getElementById('opt-max-profit');
    const kpiMaxLoss = document.getElementById('opt-max-loss');
    const kpiBreakeven = document.getElementById('opt-breakeven');
    const kpiPop = document.getElementById('opt-pop');
    const kpiGreeks = document.getElementById('opt-net-greeks');
    const kpiMargin = document.getElementById('opt-est-margin');
    const kpiPremium = document.getElementById('opt-net-premium');

    let currentIdx = 'NIFTY';
    let legs = [];
    let hoverSpot = null;

    function syncLegResolution(leg) {
      const meta = TS.INDICES[currentIdx];
      const spot = Math.max(100, parseFloat(spotIn.value) || meta.defaultSpot);
      const dte = parseInt(dteSlider.value, 10) || 6;
      const iv = meta.defaultIv + (parseFloat(ivSlider.value) || 0);
      const res = resolveStrikeForLeg(spot, meta.strikeStep, iv, dte, leg);
      leg.strike = res.strike;
      leg.entry = res.price;
      leg.delta = res.delta;
      leg.iv = meta.defaultIv;
      return leg;
    }

    function makeLeg(overrides) {
      return syncLegResolution({
        side: 'SELL',
        type: 'CE',
        strikeMode: 'ATM',
        strikeOffset: 0,
        pctOffset: 0,
        straddleMult: 0,
        waitTradePct: 0,
        targetPremium: 110,
        targetDelta: 0.30,
        lots: 1,
        slPct: 25,
        tpPct: 60,
        trailPct: 15,
        reentryMax: 0,
        ...overrides
      });
    }

    function loadStrategyPreset(preset) {
      const meta = TS.INDICES[currentIdx];
      const step = meta.strikeStep;

      if (preset === 'straddle') {
        if (stratNameIn) stratNameIn.value = '09:20 ATM Short Straddle (25% SL)';
        legs = [
          makeLeg({ side: 'SELL', type: 'CE', strikeMode: 'ATM', strikeOffset: 0, slPct: 25, tpPct: 70, trailPct: 15, reentryMax: 1 }),
          makeLeg({ side: 'SELL', type: 'PE', strikeMode: 'ATM', strikeOffset: 0, slPct: 25, tpPct: 70, trailPct: 15, reentryMax: 1 })
        ];
      } else if (preset === 'iron-condor') {
        if (stratNameIn) stratNameIn.value = 'Weekly Iron Condor Hedge';
        legs = [
          makeLeg({ side: 'SELL', type: 'CE', strikeMode: 'STRADDLE_WIDTH', straddleMult: 1.0, slPct: 60, tpPct: 80, trailPct: 0 }),
          makeLeg({ side: 'BUY', type: 'CE', strikeMode: 'STRADDLE_WIDTH', straddleMult: 2.0, slPct: 0, tpPct: 0, trailPct: 0 }),
          makeLeg({ side: 'SELL', type: 'PE', strikeMode: 'STRADDLE_WIDTH', straddleMult: -1.0, slPct: 60, tpPct: 80, trailPct: 0 }),
          makeLeg({ side: 'BUY', type: 'PE', strikeMode: 'STRADDLE_WIDTH', straddleMult: -2.0, slPct: 0, tpPct: 0, trailPct: 0 })
        ];
      } else if (preset === 'bull-call') {
        if (stratNameIn) stratNameIn.value = 'Intraday Bull Call Debit Spread';
        legs = [
          makeLeg({ side: 'BUY', type: 'CE', strikeMode: 'ATM', strikeOffset: 0, slPct: 30, tpPct: 60, trailPct: 15 }),
          makeLeg({ side: 'SELL', type: 'CE', strikeMode: 'ATM_PCT', pctOffset: 1.2, slPct: 40, tpPct: 80, trailPct: 0 })
        ];
      } else {
        if (stratNameIn) stratNameIn.value = '~₹90 Closest-Premium Short Strangle';
        legs = [
          makeLeg({ side: 'SELL', type: 'CE', strikeMode: 'PREMIUM', targetPremium: 90, slPct: 30, tpPct: 75, trailPct: 15, reentryMax: 1 }),
          makeLeg({ side: 'SELL', type: 'PE', strikeMode: 'PREMIUM', targetPremium: 90, slPct: 30, tpPct: 75, trailPct: 15, reentryMax: 1 })
        ];
      }

      document.querySelectorAll('[data-opt-preset]').forEach((b) => {
        b.classList.toggle('is-active', b.getAttribute('data-opt-preset') === preset);
      });
      renderLegs();
      renderOptionChain();
      recalcAndDraw();
    }

    function renderOptionChain() {
      if (!chainBody) return;
      const meta = TS.INDICES[currentIdx];
      const spot = Math.max(100, parseFloat(spotIn.value) || meta.defaultSpot);
      const atm = Math.round(spot / meta.strikeStep) * meta.strikeStep;
      const dte = Math.max(1, parseInt(dteSlider.value, 10) || 6);
      const iv = Math.max(5, meta.defaultIv + (parseFloat(ivSlider.value) || 0)) / 100;
      const T = dte / 365;

      const rows = [];
      for (let i = -5; i <= 5; i++) {
        const k = atm + i * meta.strikeStep;
        if (k <= 0) continue;
        const ce = bsPriceAndGreeks(spot, k, T, 0.07, iv, 'CE');
        const pe = bsPriceAndGreeks(spot, k, T, 0.07, iv, 'PE');
        rows.push(`
          <tr class="${k === atm ? 'oc-atm-row' : ''}">
            <td>
              <button type="button" class="oc-act-btn buy" data-oc-add="BUY:CE:${k}">+B</button>
              <button type="button" class="oc-act-btn sell" data-oc-add="SELL:CE:${k}">+S</button>
            </td>
            <td>${ce.price.toFixed(1)}</td>
            <td>${ce.delta.toFixed(2)}</td>
            <td><strong>${k}</strong></td>
            <td>${pe.delta.toFixed(2)}</td>
            <td>${pe.price.toFixed(1)}</td>
            <td>
              <button type="button" class="oc-act-btn buy" data-oc-add="BUY:PE:${k}">+B</button>
              <button type="button" class="oc-act-btn sell" data-oc-add="SELL:PE:${k}">+S</button>
            </td>
          </tr>
        `);
      }
      chainBody.innerHTML = rows.join('');
      chainBody.querySelectorAll('[data-oc-add]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [side, type, strikeStr] = btn.getAttribute('data-oc-add').split(':');
          const strikeVal = parseInt(strikeStr, 10);
          legs.push(makeLeg({ side, type, strikeMode: 'ATM', strikeOffset: strikeVal - atm }));
          renderLegs();
          recalcAndDraw();
        });
      });
    }

    function renderLegs() {
      const meta = TS.INDICES[currentIdx];
      const spot = Math.max(100, parseFloat(spotIn.value) || meta.defaultSpot);
      const atm = Math.round(spot / meta.strikeStep) * meta.strikeStep;

      legsWrap.innerHTML = '';
      legs.forEach((leg, i) => {
        const card = document.createElement('div');
        card.className = 'leg-row';

        const top = document.createElement('div');
        top.className = 'leg-top';

        const sideSel = document.createElement('select');
        sideSel.className = 'select';
        sideSel.innerHTML = '<option value="BUY">BUY</option><option value="SELL">SELL</option>';
        sideSel.value = leg.side;
        sideSel.addEventListener('change', () => { legs[i].side = sideSel.value; recalcAndDraw(); });

        const typeSel = document.createElement('select');
        typeSel.className = 'select';
        typeSel.innerHTML = '<option value="CE">CE</option><option value="PE">PE</option>';
        typeSel.value = leg.type;
        typeSel.addEventListener('change', () => {
          legs[i].type = typeSel.value;
          syncLegResolution(legs[i]);
          renderLegs();
          recalcAndDraw();
        });

        const modeSel = document.createElement('select');
        modeSel.className = 'select';
        modeSel.title = 'Strike Selection Mode';
        modeSel.innerHTML =
          '<option value="ATM">ATM Offset</option>' +
          '<option value="PREMIUM">Closest ₹</option>' +
          '<option value="DELTA">Target Δ</option>' +
          '<option value="ATM_PCT">% of Spot</option>' +
          '<option value="STRADDLE_WIDTH">× Straddle</option>';
        modeSel.value = leg.strikeMode || 'ATM';
        modeSel.addEventListener('change', () => {
          legs[i].strikeMode = modeSel.value;
          syncLegResolution(legs[i]);
          renderLegs();
          recalcAndDraw();
        });

        const targetIn = document.createElement('input');
        targetIn.type = 'number';
        targetIn.className = 'input mono';
        if (leg.strikeMode === 'PREMIUM') {
          targetIn.step = '5';
          targetIn.value = leg.targetPremium;
          targetIn.title = 'Target Option Premium (₹)';
        } else if (leg.strikeMode === 'DELTA') {
          targetIn.step = '0.05';
          targetIn.value = leg.targetDelta;
          targetIn.title = 'Target Option Delta (0.05 to 0.90)';
        } else if (leg.strikeMode === 'ATM_PCT') {
          targetIn.step = '0.25';
          targetIn.value = leg.pctOffset;
          targetIn.title = '% Offset from Spot (e.g. 1.5 for +1.5% OTM)';
        } else if (leg.strikeMode === 'STRADDLE_WIDTH') {
          targetIn.step = '0.5';
          targetIn.value = leg.straddleMult;
          targetIn.title = 'Multiplier of ATM Straddle Price (e.g. 1.0 or -1.0)';
        } else {
          targetIn.step = String(meta.strikeStep);
          targetIn.value = leg.strike;
          targetIn.title = 'Option Strike Price';
        }
        targetIn.addEventListener('input', () => {
          const val = parseFloat(targetIn.value);
          if (Number.isNaN(val)) return;
          if (legs[i].strikeMode === 'PREMIUM') {
            legs[i].targetPremium = Math.max(5, val);
          } else if (legs[i].strikeMode === 'DELTA') {
            legs[i].targetDelta = Math.min(0.95, Math.max(0.05, val));
          } else if (legs[i].strikeMode === 'ATM_PCT') {
            legs[i].pctOffset = val;
          } else if (legs[i].strikeMode === 'STRADDLE_WIDTH') {
            legs[i].straddleMult = val;
          } else {
            legs[i].strikeOffset = Math.round((val - atm) / meta.strikeStep) * meta.strikeStep;
          }
          syncLegResolution(legs[i]);
          infoSpan.textContent = `${legs[i].strike} ${legs[i].type} • Prem ₹${legs[i].entry} • Δ ${legs[i].delta} • Qty ${legs[i].lots * meta.lotSize}`;
          recalcAndDraw();
        });

        const lotsIn = document.createElement('input');
        lotsIn.type = 'number';
        lotsIn.min = '1';
        lotsIn.className = 'input mono';
        lotsIn.value = leg.lots;
        lotsIn.title = 'Lots';
        lotsIn.addEventListener('input', () => { legs[i].lots = Math.max(1, parseInt(lotsIn.value, 10) || 1); recalcAndDraw(); });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-secondary btn-sm';
        delBtn.textContent = '×';
        delBtn.disabled = legs.length <= 1;
        delBtn.addEventListener('click', () => {
          legs.splice(i, 1);
          renderLegs();
          recalcAndDraw();
        });

        top.append(sideSel, typeSel, modeSel, targetIn, lotsIn, delBtn);

        const rules = document.createElement('div');
        rules.className = 'leg-rules';

        function makeMini(label, val, stepVal, minVal, onUpdate) {
          const box = document.createElement('div');
          box.className = 'leg-mini-field';
          const lbl = document.createElement('span');
          lbl.textContent = label;
          const inp = document.createElement('input');
          inp.type = 'number';
          inp.className = 'input mono';
          inp.step = stepVal;
          if (minVal !== null) inp.min = String(minVal);
          inp.value = val;
          inp.addEventListener('input', () => onUpdate(parseFloat(inp.value) || 0));
          box.append(lbl, inp);
          return box;
        }

        const slField = makeMini('Leg SL %', leg.slPct || 0, '5', 0, (v) => { legs[i].slPct = Math.max(0, v); });
        const tpField = makeMini('Target %', leg.tpPct || 0, '5', 0, (v) => { legs[i].tpPct = Math.max(0, v); });
        const trField = makeMini('Trail %', leg.trailPct || 0, '5', 0, (v) => { legs[i].trailPct = Math.max(0, v); });
        const reField = makeMini('Re-Entry', leg.reentryMax || 0, '1', 0, (v) => { legs[i].reentryMax = Math.min(4, Math.max(0, Math.floor(v))); });
        const wtField = makeMini('W&T %', leg.waitTradePct || 0, '5', -50, (v) => { legs[i].waitTradePct = Math.max(-60, Math.min(60, v)); });

        rules.append(slField, tpField, trField, reField, wtField);

        const infoSpan = document.createElement('div');
        infoSpan.className = 'mono';
        infoSpan.style.fontSize = '11px';
        infoSpan.style.color = 'var(--ink-secondary)';
        infoSpan.textContent = `${leg.strike} ${leg.type} • Prem ₹${leg.entry} • Δ ${leg.delta || 0} • Qty ${leg.lots * meta.lotSize}`;

        card.append(top, rules, infoSpan);
        legsWrap.appendChild(card);
      });
    }

    function evalPortfolio(S, simDte, ivShift) {
      const lotSize = TS.INDICES[currentIdx].lotSize;
      let expiryPnl = 0;
      let simPnl = 0;
      let netDelta = 0, netTheta = 0, netVega = 0, netGamma = 0;

      for (const leg of legs) {
        const dir = leg.side === 'BUY' ? 1 : -1;
        const qty = leg.lots * lotSize;
        const intrinsic = leg.type === 'CE' ? Math.max(0, S - leg.strike) : Math.max(0, leg.strike - S);
        expiryPnl += (intrinsic - leg.entry) * dir * qty;

        const effIv = Math.max(3, (leg.iv || 15) + ivShift) / 100;
        const T = Math.max(0, simDte) / 365;
        const bs = bsPriceAndGreeks(S, leg.strike, T, 0.07, effIv, leg.type);
        simPnl += (bs.price - leg.entry) * dir * qty;
        netDelta += bs.delta * dir * leg.lots;
        netTheta += bs.thetaDaily * dir * qty;
        netVega += bs.vegaPerPct * dir * qty;
        netGamma += bs.gamma * dir * qty;
      }

      return { expiryPnl, simPnl, netDelta, netTheta, netVega, netGamma };
    }

    function recalcAndDraw() {
      const meta = TS.INDICES[currentIdx];
      const spot = Math.max(100, parseFloat(spotIn.value) || meta.defaultSpot);
      const dte = parseInt(dteSlider.value, 10) || 0;
      const ivShift = parseFloat(ivSlider.value) || 0;
      dteLabel.textContent = `${dte} DTE`;
      ivLabel.textContent = `${ivShift >= 0 ? '+' : ''}${ivShift}%`;

      const minS = spot * 0.90;
      const maxS = spot * 1.10;
      const steps = 140;
      const pts = [];

      let maxProfit = -Infinity;
      let maxLoss = Infinity;
      const breakevens = [];

      for (let i = 0; i <= steps; i++) {
        const s = minS + ((maxS - minS) * i) / steps;
        const res = evalPortfolio(s, dte, ivShift);
        pts.push({ s, expiryPnl: res.expiryPnl, simPnl: res.simPnl });
        if (res.expiryPnl > maxProfit) maxProfit = res.expiryPnl;
        if (res.expiryPnl < maxLoss) maxLoss = res.expiryPnl;
        if (i > 0) {
          const prev = pts[i - 1];
          if ((prev.expiryPnl <= 0 && res.expiryPnl > 0) || (prev.expiryPnl >= 0 && res.expiryPnl < 0)) {
            const frac = Math.abs(prev.expiryPnl) / (Math.abs(prev.expiryPnl) + Math.abs(res.expiryPnl));
            breakevens.push(Math.round(prev.s + (s - prev.s) * frac));
          }
        }
      }

      const leftSlope = pts[1].expiryPnl - pts[0].expiryPnl;
      const rightSlope = pts[pts.length - 1].expiryPnl - pts[pts.length - 2].expiryPnl;
      const unlimitedProfit = leftSlope < -5 || rightSlope > 5;
      const unlimitedLoss = leftSlope > 5 || rightSlope < -5;

      kpiMaxProfit.textContent = unlimitedProfit ? 'Unlimited' : TS.formatINR(maxProfit);
      kpiMaxProfit.className = 'kpi-val val-bull';
      kpiMaxLoss.textContent = unlimitedLoss ? 'Unlimited' : TS.formatINR(maxLoss);
      kpiMaxLoss.className = 'kpi-val val-bear';
      kpiBreakeven.textContent = breakevens.length ? breakevens.map((b) => b.toLocaleString('en-IN')).join(' / ') : 'None in ±10%';

      const atSpot = evalPortfolio(spot, dte, ivShift);
      kpiGreeks.textContent = `Δ ${atSpot.netDelta.toFixed(2)} | Θ ${TS.formatSignedINR(atSpot.netTheta)}/d`;

      const est = estimateStrategyMargin(currentIdx, spot, legs);
      if (kpiMargin) kpiMargin.textContent = TS.formatINR(est.totalMargin);
      if (kpiPremium) {
        kpiPremium.textContent = `${est.netPremiumCashflow >= 0 ? 'Credit ' : 'Debit '}${TS.formatINR(Math.abs(est.netPremiumCashflow))}`;
        kpiPremium.className = 'kpi-val ' + (est.netPremiumCashflow >= 0 ? 'val-bull' : '');
      }

      const sigmaEff = Math.max(0.05, (meta.defaultIv + ivShift) / 100);
      const tPop = Math.max(1, dte) / 365;
      const denom = sigmaEff * Math.sqrt(tPop);
      const mu = (0.07 - 0.5 * sigmaEff * sigmaEff) * tPop;
      let pop = 0;
      for (let i = 1; i < pts.length; i++) {
        if ((pts[i - 1].expiryPnl + pts[i].expiryPnl) / 2 > 0) {
          const z0 = (Math.log(pts[i - 1].s / spot) - mu) / denom;
          const z1 = (Math.log(pts[i].s / spot) - mu) / denom;
          pop += Math.max(0, normCdf(z1) - normCdf(z0));
        }
      }
      if (pts[0].expiryPnl > 0) pop += normCdf((Math.log(pts[0].s / spot) - mu) / denom);
      if (pts[pts.length - 1].expiryPnl > 0) pop += 1 - normCdf((Math.log(pts[pts.length - 1].s / spot) - mu) / denom);
      if (kpiPop) kpiPop.textContent = `${Math.min(99.9, Math.max(0.1, pop * 100)).toFixed(1)}%`;

      drawPayoffChart(pts, spot, dte);
    }

    function drawPayoffChart(pts, spot, dte) {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const W = Math.max(320, rect.width || 680);
      const H = 320;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);

      const pad = { l: 68, r: 20, t: 22, b: 36 };
      const plotW = W - pad.l - pad.r;
      const plotH = H - pad.t - pad.b;

      let minY = 0, maxY = 0;
      pts.forEach((p) => {
        minY = Math.min(minY, p.expiryPnl, p.simPnl);
        maxY = Math.max(maxY, p.expiryPnl, p.simPnl);
      });
      const yRange = Math.max(1000, maxY - minY);
      minY -= yRange * 0.12;
      maxY += yRange * 0.12;

      const minS = pts[0].s;
      const maxS = pts[pts.length - 1].s;
      const xOf = (s) => pad.l + ((s - minS) / (maxS - minS)) * plotW;
      const yOf = (y) => pad.t + ((maxY - y) / (maxY - minY)) * plotH;
      const zeroY = yOf(0);

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.font = '11px JetBrains Mono, monospace';
      ctx.fillStyle = '#64748B';
      for (let g = 0; g <= 4; g++) {
        const val = minY + ((maxY - minY) * g) / 4;
        const py = yOf(val);
        ctx.beginPath();
        ctx.moveTo(pad.l, py);
        ctx.lineTo(W - pad.r, py);
        ctx.stroke();
        ctx.fillText(TS.formatINR(Math.round(val)), 6, py + 4);
      }

      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(pad.l, zeroY);
      ctx.lineTo(W - pad.r, zeroY);
      ctx.stroke();

      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        const avg = (p0.expiryPnl + p1.expiryPnl) / 2;
        ctx.fillStyle = avg >= 0 ? 'rgba(15, 118, 110, 0.15)' : 'rgba(185, 28, 28, 0.14)';
        ctx.beginPath();
        ctx.moveTo(xOf(p0.s), zeroY);
        ctx.lineTo(xOf(p0.s), yOf(p0.expiryPnl));
        ctx.lineTo(xOf(p1.s), yOf(p1.expiryPnl));
        ctx.lineTo(xOf(p1.s), zeroY);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(xOf(p.s), yOf(p.expiryPnl));
        else ctx.lineTo(xOf(p.s), yOf(p.expiryPnl));
      });
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#1E3A8A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(xOf(p.s), yOf(p.simPnl));
        else ctx.lineTo(xOf(p.s), yOf(p.simPnl));
      });
      ctx.stroke();
      ctx.restore();

      const sx = xOf(spot);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(sx, pad.t);
      ctx.lineTo(sx, H - pad.b);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#0F172A';
      ctx.fillText(`Spot ${Math.round(spot)}`, sx - 28, H - 12);

      ctx.fillStyle = '#0F172A';
      ctx.fillRect(pad.l, 6, 12, 3);
      ctx.fillText('Expiry P&L', pad.l + 16, 11);
      ctx.fillStyle = '#1E3A8A';
      ctx.fillRect(pad.l + 96, 6, 12, 3);
      ctx.fillText(`T+0 (${dte}d)`, pad.l + 112, 11);

      if (hoverSpot !== null) {
        const hx = xOf(hoverSpot);
        const ev = evalPortfolio(hoverSpot, dte, parseFloat(ivSlider.value) || 0);
        ctx.strokeStyle = '#94A3B8';
        ctx.beginPath();
        ctx.moveTo(hx, pad.t);
        ctx.lineTo(hx, H - pad.b);
        ctx.stroke();

        const boxText = `Spot ${Math.round(hoverSpot)} | Exp: ${TS.formatSignedINR(ev.expiryPnl)}`;
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(Math.min(W - 210, Math.max(pad.l, hx - 90)), pad.t + 6, 200, 22);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(boxText, Math.min(W - 202, Math.max(pad.l + 8, hx - 82)), pad.t + 20);
      }
    }

    function refreshSavedDropdown() {
      if (!savedSel) return;
      let store = [];
      try { store = JSON.parse(localStorage.getItem(SAVED_STRATS_KEY) || '[]'); } catch (_) {}
      savedSel.innerHTML = '<option value="">-- Load Saved Strategy --</option>' +
        store.map((s, idx) => `<option value="${idx}">${s.name} (${s.underlying})</option>`).join('');
    }

    function applyImportedStrategy(strat) {
      if (!strat || !Array.isArray(strat.legs)) return;
      if (strat.underlying && TS.INDICES[strat.underlying]) {
        currentIdx = strat.underlying;
        indexSel.value = currentIdx;
        spotIn.value = strat.spot || TS.INDICES[currentIdx].defaultSpot;
      }
      if (stratNameIn && strat.name) stratNameIn.value = strat.name;
      if (entryTimeIn && strat.entry_time) entryTimeIn.value = strat.entry_time;
      if (exitTimeIn && strat.exit_time) exitTimeIn.value = strat.exit_time;
      if (overallSlIn && strat.overall_sl !== undefined) overallSlIn.value = strat.overall_sl;
      if (overallTpIn && strat.overall_tp !== undefined) overallTpIn.value = strat.overall_tp;
      if (slToCostIn && strat.sl_to_cost_other_leg !== undefined) slToCostIn.checked = Boolean(strat.sl_to_cost_other_leg);
      if (sqOffModeSel && strat.sq_off_mode) sqOffModeSel.value = strat.sq_off_mode;
      if (lockTriggerIn && strat.lock_profit_trigger !== undefined) lockTriggerIn.value = strat.lock_profit_trigger;
      if (lockMinIn && strat.lock_profit_min !== undefined) lockMinIn.value = strat.lock_profit_min;
      legs = strat.legs.map((l) => makeLeg({
        side: l.side,
        type: l.type,
        strikeMode: l.strike_mode || l.strikeMode || 'ATM',
        strikeOffset: l.strike_offset || l.strikeOffset || 0,
        pctOffset: l.pct_offset || l.pctOffset || 0,
        straddleMult: l.straddle_mult || l.straddleMult || 0,
        waitTradePct: l.wait_trade_pct || l.waitTradePct || 0,
        targetPremium: l.target_premium || l.targetPremium || 100,
        targetDelta: l.target_delta || l.targetDelta || 0.25,
        lots: l.lots || 1,
        slPct: l.sl_pct ?? l.slPct ?? 25,
        tpPct: l.tp_pct ?? l.tpPct ?? 60,
        trailPct: l.trail_pct ?? l.trailPct ?? 0,
        reentryMax: l.reentry_max ?? l.reentryMax ?? 0
      }));
      renderLegs();
      renderOptionChain();
      recalcAndDraw();
    }

    TS.getActiveOptionsStrategy = function () {
      const meta = TS.INDICES[currentIdx];
      const spot = Math.max(100, parseFloat(spotIn.value) || meta.defaultSpot);
      const est = estimateStrategyMargin(currentIdx, spot, legs);
      const activeDays = dayChecks.filter((d) => !d.el || d.el.checked).map((d) => d.day);
      return {
        name: (stratNameIn && stratNameIn.value.trim()) || `${currentIdx} Options Strategy`,
        underlying: currentIdx,
        spot,
        dte: Math.max(1, parseInt(dteSlider.value, 10) || 5),
        ivShift: parseFloat(ivSlider.value) || 0,
        estMargin: est.totalMargin,
        slippagePct: parseFloat(slippageSel && slippageSel.value) || 0.5,
        activeDays: activeDays.length ? activeDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        entry_time: (entryTimeIn && entryTimeIn.value) || '09:20',
        exit_time: (exitTimeIn && exitTimeIn.value) || '15:15',
        sl_to_cost_other_leg: slToCostIn ? slToCostIn.checked : true,
        sq_off_mode: (sqOffModeSel && sqOffModeSel.value) || 'ONE_LEG',
        overall_sl: Math.max(0, parseFloat(overallSlIn && overallSlIn.value) || 0),
        overall_tp: Math.max(0, parseFloat(overallTpIn && overallTpIn.value) || 0),
        lock_profit_trigger: Math.max(0, parseFloat(lockTriggerIn && lockTriggerIn.value) || 0),
        lock_profit_min: Math.max(0, parseFloat(lockMinIn && lockMinIn.value) || 0),
        legs: legs.map((l) => ({
          side: l.side,
          type: l.type,
          strike_mode: l.strikeMode || 'ATM',
          strike_offset: l.strikeOffset || 0,
          pct_offset: l.pctOffset || 0,
          straddle_mult: l.straddleMult || 0,
          wait_trade_pct: l.waitTradePct || 0,
          target_premium: l.targetPremium || 100,
          target_delta: l.targetDelta || 0.25,
          strike: l.strike,
          lots: l.lots || 1,
          entry: l.entry,
          sl_pct: l.slPct || 0,
          tp_pct: l.tpPct || 0,
          trail_pct: l.trailPct || 0,
          reentry_max: l.reentryMax || 0
        }))
      };
    };

    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const spot = parseFloat(spotIn.value) || TS.INDICES[currentIdx].defaultSpot;
      const padL = 68, padR = 20;
      const ratio = (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR);
      if (ratio >= 0 && ratio <= 1) hoverSpot = spot * 0.90 + ratio * (spot * 0.20);
      else hoverSpot = null;
      recalcAndDraw();
    });

    canvas.addEventListener('mouseleave', () => {
      hoverSpot = null;
      recalcAndDraw();
    });

    indexSel.addEventListener('change', () => {
      currentIdx = indexSel.value;
      spotIn.value = TS.INDICES[currentIdx].defaultSpot;
      loadStrategyPreset('iron-condor');
    });

    [spotIn, dteSlider, ivSlider].forEach((el) => {
      el.addEventListener('input', () => {
        legs.forEach((l) => syncLegResolution(l));
        renderLegs();
        renderOptionChain();
        recalcAndDraw();
      });
    });

    document.querySelectorAll('[data-opt-preset]').forEach((btn) => {
      btn.addEventListener('click', () => loadStrategyPreset(btn.getAttribute('data-opt-preset')));
    });

    addLegBtn.addEventListener('click', () => {
      legs.push(makeLeg({ side: 'BUY', type: 'CE', strikeMode: 'ATM', strikeOffset: 0 }));
      renderLegs();
      recalcAndDraw();
    });

    if (chainToggleBtn && chainDrawer) {
      chainToggleBtn.addEventListener('click', () => {
        const open = chainDrawer.style.display !== 'none';
        chainDrawer.style.display = open ? 'none' : 'block';
        chainToggleBtn.textContent = open ? 'Open Option Chain (+B/+S)' : 'Hide Option Chain';
        if (!open) renderOptionChain();
      });
    }

    if (expiryOnlyBtn) {
      expiryOnlyBtn.addEventListener('click', () => {
        dayChecks.forEach((d) => {
          if (d.el) d.el.checked = (d.day === 'Thu' || d.day === 'Tue');
        });
      });
    }

    if (saveStratBtn) {
      saveStratBtn.addEventListener('click', () => {
        let store = [];
        try { store = JSON.parse(localStorage.getItem(SAVED_STRATS_KEY) || '[]'); } catch (_) {}
        const cur = TS.getActiveOptionsStrategy();
        const filtered = store.filter((s) => s.name !== cur.name);
        filtered.unshift(cur);
        localStorage.setItem(SAVED_STRATS_KEY, JSON.stringify(filtered.slice(0, 15)));
        refreshSavedDropdown();
      });
    }

    if (savedSel) {
      savedSel.addEventListener('change', () => {
        const idx = parseInt(savedSel.value, 10);
        if (Number.isNaN(idx)) return;
        let store = [];
        try { store = JSON.parse(localStorage.getItem(SAVED_STRATS_KEY) || '[]'); } catch (_) {}
        if (store[idx]) applyImportedStrategy(store[idx]);
      });
    }

    if (exportJsonBtn) {
      exportJsonBtn.addEventListener('click', () => {
        const strat = TS.getActiveOptionsStrategy();
        const blob = new Blob([JSON.stringify(strat, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${strat.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
        a.click();
      });
    }

    if (importJsonIn) {
      importJsonIn.addEventListener('change', async () => {
        const f = importJsonIn.files && importJsonIn.files[0];
        if (!f) return;
        try {
          applyImportedStrategy(JSON.parse(await f.text()));
        } catch (_) {}
        importJsonIn.value = '';
      });
    }

    if (toBacktestBtn) {
      toBacktestBtn.addEventListener('click', () => {
        const strat = TS.getActiveOptionsStrategy();
        if (typeof TS.runOptionsStrategyBacktest === 'function') {
          TS.runOptionsStrategyBacktest(strat);
        }
        if (typeof TS.activateModule === 'function') TS.activateModule('backtest');
      });
    }

    if (deployPaperBtn) {
      deployPaperBtn.addEventListener('click', () => {
        const strat = TS.getActiveOptionsStrategy();
        if (typeof TS.deployOptionsAlgo === 'function') {
          TS.deployOptionsAlgo({ ...strat, mode: 'PAPER', auto_execute_now: true });
        }
        if (typeof TS.activateModule === 'function') TS.activateModule('broker');
      });
    }

    if (deployLiveBtn) {
      deployLiveBtn.addEventListener('click', () => {
        const strat = TS.getActiveOptionsStrategy();
        if (typeof TS.deployOptionsAlgo === 'function') {
          TS.deployOptionsAlgo({ ...strat, mode: 'LIVE', auto_execute_now: true });
        }
        if (typeof TS.activateModule === 'function') TS.activateModule('broker');
      });
    }

    window.addEventListener('resize', recalcAndDraw);
    refreshSavedDropdown();
    loadStrategyPreset('iron-condor');
  };
})(window.TradeSim);
