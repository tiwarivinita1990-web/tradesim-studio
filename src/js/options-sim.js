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

    const kpiMaxProfit = document.getElementById('opt-max-profit');
    const kpiMaxLoss = document.getElementById('opt-max-loss');
    const kpiBreakeven = document.getElementById('opt-breakeven');
    const kpiPop = document.getElementById('opt-pop');
    const kpiGreeks = document.getElementById('opt-net-greeks');

    let currentIdx = 'NIFTY';
    let legs = [];
    let hoverSpot = null;

    function roundToStep(val, step) {
      return Math.round(val / step) * step;
    }

    function priceForLeg(spot, strike, type, ivPct, dteDays) {
      const T = Math.max(1, dteDays) / 365;
      return Math.max(1, Number(bsPriceAndGreeks(spot, strike, T, 0.07, ivPct / 100, type).price.toFixed(1)));
    }

    function loadStrategyPreset(preset) {
      const meta = TS.INDICES[currentIdx];
      const spot = parseFloat(spotIn.value) || meta.defaultSpot;
      const atm = roundToStep(spot, meta.strikeStep);
      const step = meta.strikeStep;
      const iv = meta.defaultIv;
      const dte = parseInt(dteSlider.value, 10) || 6;

      if (preset === 'straddle') {
        legs = [
          { side: 'SELL', type: 'CE', strike: atm, lots: 1, entry: priceForLeg(spot, atm, 'CE', iv, dte), iv },
          { side: 'SELL', type: 'PE', strike: atm, lots: 1, entry: priceForLeg(spot, atm, 'PE', iv, dte), iv }
        ];
      } else if (preset === 'iron-condor') {
        legs = [
          { side: 'SELL', type: 'CE', strike: atm + step * 3, lots: 1, entry: priceForLeg(spot, atm + step * 3, 'CE', iv, dte), iv },
          { side: 'BUY', type: 'CE', strike: atm + step * 6, lots: 1, entry: priceForLeg(spot, atm + step * 6, 'CE', iv, dte), iv },
          { side: 'SELL', type: 'PE', strike: atm - step * 3, lots: 1, entry: priceForLeg(spot, atm - step * 3, 'PE', iv, dte), iv },
          { side: 'BUY', type: 'PE', strike: atm - step * 6, lots: 1, entry: priceForLeg(spot, atm - step * 6, 'PE', iv, dte), iv }
        ];
      } else if (preset === 'bull-call') {
        legs = [
          { side: 'BUY', type: 'CE', strike: atm, lots: 1, entry: priceForLeg(spot, atm, 'CE', iv, dte), iv },
          { side: 'SELL', type: 'CE', strike: atm + step * 4, lots: 1, entry: priceForLeg(spot, atm + step * 4, 'CE', iv, dte), iv }
        ];
      } else {
        // Long Strangle
        legs = [
          { side: 'BUY', type: 'CE', strike: atm + step * 2, lots: 1, entry: priceForLeg(spot, atm + step * 2, 'CE', iv, dte), iv },
          { side: 'BUY', type: 'PE', strike: atm - step * 2, lots: 1, entry: priceForLeg(spot, atm - step * 2, 'PE', iv, dte), iv }
        ];
      }

      document.querySelectorAll('[data-opt-preset]').forEach((b) => {
        b.classList.toggle('is-active', b.getAttribute('data-opt-preset') === preset);
      });
      renderLegs();
      recalcAndDraw();
    }

    function renderLegs() {
      legsWrap.innerHTML = '';
      legs.forEach((leg, i) => {
        const row = document.createElement('div');
        row.className = 'leg-row';

        const sideSel = document.createElement('select');
        sideSel.className = 'select';
        sideSel.innerHTML = '<option value="BUY">BUY</option><option value="SELL">SELL</option>';
        sideSel.value = leg.side;
        sideSel.addEventListener('change', () => { legs[i].side = sideSel.value; recalcAndDraw(); });

        const typeSel = document.createElement('select');
        typeSel.className = 'select';
        typeSel.innerHTML = '<option value="CE">CE</option><option value="PE">PE</option>';
        typeSel.value = leg.type;
        typeSel.addEventListener('change', () => { legs[i].type = typeSel.value; recalcAndDraw(); });

        const strikeIn = document.createElement('input');
        strikeIn.type = 'number';
        strikeIn.className = 'input mono';
        strikeIn.value = leg.strike;
        strikeIn.title = 'Strike Price';
        strikeIn.addEventListener('input', () => { legs[i].strike = parseFloat(strikeIn.value) || 0; recalcAndDraw(); });

        const lotsIn = document.createElement('input');
        lotsIn.type = 'number';
        lotsIn.min = '1';
        lotsIn.className = 'input mono';
        lotsIn.value = leg.lots;
        lotsIn.title = 'Lots';
        lotsIn.addEventListener('input', () => { legs[i].lots = Math.max(1, parseInt(lotsIn.value, 10) || 1); recalcAndDraw(); });

        const premIn = document.createElement('input');
        premIn.type = 'number';
        premIn.step = '0.5';
        premIn.className = 'input mono';
        premIn.value = leg.entry;
        premIn.title = 'Entry Premium';
        premIn.addEventListener('input', () => { legs[i].entry = parseFloat(premIn.value) || 0; recalcAndDraw(); });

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

        row.append(sideSel, typeSel, strikeIn, lotsIn, premIn, delBtn);
        legsWrap.appendChild(row);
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

      // Check slope at edges for unlimited profit/loss detection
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

      // Log-normal Probability of Profit (POP) integration across profit regions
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
      // Handle tails beyond ±10%
      if (pts[0].expiryPnl > 0) {
        pop += normCdf((Math.log(pts[0].s / spot) - mu) / denom);
      }
      if (pts[pts.length - 1].expiryPnl > 0) {
        pop += 1 - normCdf((Math.log(pts[pts.length - 1].s / spot) - mu) / denom);
      }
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

      // Subtle gridlines
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'right';
      for (let g = 0; g <= 4; g++) {
        const val = minY + ((maxY - minY) * g) / 4;
        const y = yOf(val);
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(W - pad.r, y);
        ctx.stroke();
        ctx.fillText(TS.formatINR(val), pad.l - 6, y + 4);
      }

      // Zero line
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(pad.l, zeroY);
      ctx.lineTo(W - pad.r, zeroY);
      ctx.stroke();

      // Shaded Expiry Profit & Loss zones
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1], p1 = pts[i];
        const x0 = xOf(p0.s), x1 = xOf(p1.s);
        const y0 = yOf(p0.expiryPnl), y1 = yOf(p1.expiryPnl);
        const avg = (p0.expiryPnl + p1.expiryPnl) / 2;
        ctx.fillStyle = avg >= 0 ? 'rgba(15, 118, 110, 0.14)' : 'rgba(185, 28, 28, 0.13)';
        ctx.beginPath();
        ctx.moveTo(x0, zeroY);
        ctx.lineTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x1, zeroY);
        ctx.closePath();
        ctx.fill();
      }

      // Expiry Payoff Line
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#0F766E';
      ctx.beginPath();
      pts.forEach((p, i) => {
        const x = xOf(p.s), y = yOf(p.expiryPnl);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // T+N Target Curve (Dashed Cobalt)
      if (dte > 0) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#1E3A8A';
        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = xOf(p.s), y = yOf(p.simPnl);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }

      // Spot vertical marker
      const sx = xOf(spot);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(sx, pad.t);
      ctx.lineTo(sx, H - pad.b);
      ctx.stroke();
      ctx.restore();

      // X-axis spot labels
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      for (let t = 0; t <= 4; t++) {
        const s = minS + ((maxS - minS) * t) / 4;
        ctx.fillText(Math.round(s).toLocaleString('en-IN'), xOf(s), H - 12);
      }

      // Legend
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F766E';
      ctx.fillText('— Expiry Payoff', pad.l + 6, 14);
      if (dte > 0) {
        ctx.fillStyle = '#1E3A8A';
        ctx.fillText(`-- T+0 (${dte} DTE)`, pad.l + 130, 14);
      }

      // Hover readout
      if (hoverSpot !== null && hoverSpot >= minS && hoverSpot <= maxS) {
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

    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const spot = parseFloat(spotIn.value) || TS.INDICES[currentIdx].defaultSpot;
      const padL = 68, padR = 20;
      const ratio = (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR);
      if (ratio >= 0 && ratio <= 1) {
        hoverSpot = spot * 0.90 + ratio * (spot * 0.20);
      } else {
        hoverSpot = null;
      }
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

    [spotIn, dteSlider, ivSlider].forEach((el) => el.addEventListener('input', recalcAndDraw));

    document.querySelectorAll('[data-opt-preset]').forEach((btn) => {
      btn.addEventListener('click', () => loadStrategyPreset(btn.getAttribute('data-opt-preset')));
    });

    addLegBtn.addEventListener('click', () => {
      const meta = TS.INDICES[currentIdx];
      const spot = parseFloat(spotIn.value) || meta.defaultSpot;
      const atm = roundToStep(spot, meta.strikeStep);
      legs.push({ side: 'BUY', type: 'CE', strike: atm, lots: 1, entry: priceForLeg(spot, atm, 'CE', meta.defaultIv, parseInt(dteSlider.value, 10) || 6), iv: meta.defaultIv });
      renderLegs();
      recalcAndDraw();
    });

    window.addEventListener('resize', recalcAndDraw);
    loadStrategyPreset('iron-condor');
  };
})(window.TradeSim);
