(function (TS) {
  TS.initRiskCalculator = function () {
    const root = document.getElementById('panel-risk');
    if (!root) return;

    // Charges Calculator inputs
    const segSel = document.getElementById('rk-segment');
    const buyIn = document.getElementById('rk-buy');
    const sellIn = document.getElementById('rk-sell');
    const qtyIn = document.getElementById('rk-qty');
    const brokIn = document.getElementById('rk-brok');

    const outGross = document.getElementById('rk-gross');
    const outCharges = document.getElementById('rk-charges');
    const outNet = document.getElementById('rk-net');
    const outBe = document.getElementById('rk-be');
    const breakdownBody = document.getElementById('rk-breakdown-body');

    // Position Sizer & Kill Switch inputs
    const capIn = document.getElementById('ps-capital');
    const riskPctIn = document.getElementById('ps-risk-pct');
    const dailyMaxPctIn = document.getElementById('ps-daily-pct');
    const slPtsIn = document.getElementById('ps-sl-pts');
    const idxSel = document.getElementById('ps-index');

    const outMaxLossTrade = document.getElementById('ps-max-trade-loss');
    const outMaxLots = document.getElementById('ps-max-lots');
    const outKillSwitch = document.getElementById('ps-kill-switch');
    const outMaxTrades = document.getElementById('ps-max-trades');

    function updateCharges() {
      const seg = segSel.value;
      const buy = parseFloat(buyIn.value) || 0;
      const sell = parseFloat(sellIn.value) || 0;
      const qty = Math.max(1, parseInt(qtyIn.value, 10) || 1);
      const brok = Math.max(0, parseFloat(brokIn.value) || 0);

      const c = TS.computeIndiaCharges(seg, buy, sell, qty, brok);
      outGross.textContent = TS.formatSignedINR(c.grossPnl);
      outGross.className = 'kpi-val ' + (c.grossPnl >= 0 ? 'val-bull' : 'val-bear');
      outCharges.textContent = TS.formatINR(c.totalCharges, 2);
      outNet.textContent = TS.formatSignedINR(c.netPnl, 2);
      outNet.className = 'kpi-val ' + (c.netPnl >= 0 ? 'val-bull' : 'val-bear');
      outBe.textContent = `${c.breakevenPts.toFixed(2)} pts`;

      const sttNote = seg === 'options' ? '0.15% Sell (Budget 2026)' : seg === 'futures' ? '0.05% Sell (Budget 2026)' : seg === 'intraday' ? '0.025% Sell' : '0.1% Buy+Sell';

      breakdownBody.innerHTML = `
        <tr><td>Turnover</td><td class="num">${TS.formatINR(c.turnover, 2)}</td></tr>
        <tr><td>Brokerage</td><td class="num">${TS.formatINR(c.brokerage, 2)}</td></tr>
        <tr><td>STT (${sttNote})</td><td class="num">${TS.formatINR(c.stt, 2)}</td></tr>
        <tr><td>Exchange Txn Charge</td><td class="num">${TS.formatINR(c.exchangeTxn, 2)}</td></tr>
        <tr><td>SEBI Turnover Fee</td><td class="num">${TS.formatINR(c.sebi, 2)}</td></tr>
        <tr><td>Stamp Duty</td><td class="num">${TS.formatINR(c.stampDuty, 2)}</td></tr>
        <tr><td>GST (18% on Brok+Txn+SEBI)</td><td class="num">${TS.formatINR(c.gst, 2)}</td></tr>
        <tr><th>Total Statutory &amp; Brok</th><th class="num">${TS.formatINR(c.totalCharges, 2)}</th></tr>
      `;
    }

    function updatePositionSizer() {
      const cap = Math.max(1000, parseFloat(capIn.value) || 500000);
      const riskPct = Math.max(0.1, parseFloat(riskPctIn.value) || 1.0);
      const dailyPct = Math.max(0.2, parseFloat(dailyMaxPctIn.value) || 2.5);
      const slPts = Math.max(1, parseFloat(slPtsIn.value) || 25);
      const lotSize = TS.INDICES[idxSel.value] ? TS.INDICES[idxSel.value].lotSize : 65;

      const maxTradeLoss = (cap * riskPct) / 100;
      const riskPerLot = slPts * lotSize;
      const allowedLots = Math.max(0, Math.floor(maxTradeLoss / riskPerLot));
      const dailyKill = (cap * dailyPct) / 100;
      const maxTrades = Math.max(1, Math.floor(dailyKill / maxTradeLoss));

      outMaxLossTrade.textContent = TS.formatINR(maxTradeLoss);
      outMaxLots.textContent = `${allowedLots} Lot${allowedLots === 1 ? '' : 's'} (${allowedLots * lotSize} qty)`;
      outKillSwitch.textContent = `-${TS.formatINR(dailyKill)}`;
      outMaxTrades.textContent = `${maxTrades} Stop-outs/day`;
    }

    [segSel, buyIn, sellIn, qtyIn, brokIn].forEach((el) => {
      el.addEventListener('input', updateCharges);
      el.addEventListener('change', updateCharges);
    });

    [capIn, riskPctIn, dailyMaxPctIn, slPtsIn, idxSel].forEach((el) => {
      el.addEventListener('input', updatePositionSizer);
      el.addEventListener('change', updatePositionSizer);
    });

    updateCharges();
    updatePositionSizer();
  };
})(window.TradeSim);
