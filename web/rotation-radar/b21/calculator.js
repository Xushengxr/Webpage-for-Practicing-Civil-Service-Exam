(function (root) {
  const feeRate = 0.0005, slippage = 0.0002, minimumFee = 5, lotSize = 100;

  function simulate(rows, initial, monthly) {
    if (!Array.isArray(rows) || !rows.length || !Number.isFinite(initial) || initial < 1 ||
        !Number.isFinite(monthly) || monthly < 0) throw new Error('请输入有效的资金金额');
    let cash = initial, units = initial, contributed = initial;
    const shares = [0, 0];
    let direction = 1, targetChi = 0, steps = 0, remaining = 0, cap = 1, previousCap = 1;
    let invested = true, anchor = 0, sold = 0, nextAction = 0, deferred = false;
    let peak = 1, maxDrawdown = 0, lastNav = 1, returnSum = 0, squaredSum = 0;
    let commission = 0, tradeCount = 0, yearStartNav = 1, yearPeak = 1;
    const dates = [], assets = [], contributions = [], navs = [], drawdowns = [], annual = [];
    const flows = [];
    let year = '', yearDrawdown = 0, yearContribution = 0, lastNavBeforeYear = 1;

    for (let index = 0; index < rows.length; index++) {
      const row = rows[index], date = row[0], opens = row.slice(1, 3), closes = row.slice(3, 5);
      const signalOpen = row.slice(5, 7), signalClose = row.slice(7, 9), ratio = row[9];
      const monthStart = !!row[12], available = !!row[15];
      cash += shares[0] * row[13] + shares[1] * row[14];
      if (index > 0) {
        if (rows[index - 1][10 + direction] >= 0.99) remaining = 45;
        cap = remaining > 0 ? 0.25 : 1;
        if (remaining > 0) remaining--;
      }
      const valueAtOpen = shares[0] * opens[0] + shares[1] * opens[1] + cash;
      const flow = index === 0 ? initial : monthStart ? monthly : 0;
      if (index > 0 && flow > 0) {
        units += flow / (valueAtOpen / units);
        cash += flow;
        contributed += flow;
      }
      if (flow) flows.push([date, -flow]);
      let rotate = false;
      if (index > 0 && monthStart) {
        let newDirection = direction;
        const previousRatio = rows[index - 1][9];
        if (previousRatio < 0.325) newDirection = 0;
        else if (previousRatio > 0.65) newDirection = 1;
        if (newDirection !== direction) {
          direction = newDirection;
          steps = 1;
          invested = true;
          anchor = signalOpen[direction];
          sold = 0;
          nextAction = 0;
          rotate = true;
        }
        if (steps > 0) {
          targetChi += ((direction === 0 ? 1 : 0) - targetChi) / steps;
          steps--;
          rotate = true;
        }
      }
      if (index === 0) anchor = signalOpen[1];
      let action = 0;
      if (!rotate && index > 0 && nextAction) {
        if (nextAction === 1) {
          invested = false;
          sold = signalOpen[direction];
        } else {
          invested = true;
          anchor = signalOpen[direction];
        }
        action = nextAction;
      }
      const exposure = cap * (invested ? 1 : 0.5);
      const total = shares[0] * opens[0] + shares[1] * opens[1] + cash;
      const current = (shares[0] * opens[0] + shares[1] * opens[1]) / total;
      const event = index === 0 || monthStart || rotate || !!action || cap !== previousCap ||
        (cap < 1 && current > exposure + 0.025) || deferred;
      deferred = event && !available;
      if (event && available) {
        const allocation = [targetChi, 1 - targetChi];
        const desired = opens.map((price, side) => Math.floor(total * allocation[side] * exposure / price / lotSize) * lotSize);
        for (let side = 0; side < 2; side++) {
          if (desired[side] >= shares[side] - 1e-9) continue;
          const quantity = shares[side] - desired[side], price = opens[side] * (1 - slippage);
          const fee = Math.min(quantity * price, Math.max(minimumFee, quantity * price * feeRate));
          cash += quantity * price - fee;
          shares[side] -= quantity;
          commission += fee;
          tradeCount++;
        }
        for (let side = 0; side < 2; side++) {
          if (desired[side] <= shares[side] + 1e-9) continue;
          const price = opens[side] * (1 + slippage);
          const affordable = Math.max(0, Math.min(cash / (price * (1 + feeRate)), (cash - minimumFee) / price));
          const quantity = Math.floor((Math.min(desired[side] - shares[side], affordable) + 1e-10) / lotSize) * lotSize;
          if (quantity <= 1e-9) continue;
          const fee = Math.max(minimumFee, quantity * price * feeRate);
          cash -= quantity * price + fee;
          shares[side] += quantity;
          commission += fee;
          tradeCount++;
        }
      }
      if (cash < -1e-6) throw new Error('模拟现金余额异常');
      cash = Math.max(0, cash);
      const asset = shares[0] * closes[0] + shares[1] * closes[1] + cash;
      const nav = asset / units;
      nextAction = 0;
      if (invested && signalClose[direction] >= anchor * 1.17) nextAction = 1;
      else if (!invested && signalClose[direction] <= sold * 0.975) nextAction = 2;
      else if (!invested && signalClose[direction] >= sold * 1.03) nextAction = 3;
      peak = Math.max(peak, nav);
      maxDrawdown = Math.max(maxDrawdown, 1 - nav / peak);
      const dailyReturn = nav / lastNav - 1;
      returnSum += dailyReturn;
      squaredSum += dailyReturn * dailyReturn;
      lastNav = nav;
      previousCap = cap;

      const currentYear = date.slice(0, 4);
      if (currentYear !== year) {
        if (year) {
          const last = annual[annual.length - 1];
          last.return = lastNavBeforeYear / yearStartNav - 1;
          last.drawdown = yearDrawdown;
          last.contribution = yearContribution;
          last.asset = assets[assets.length - 1];
          yearStartNav = lastNavBeforeYear;
        }
        year = currentYear;
        yearPeak = yearStartNav;
        yearDrawdown = 0;
        yearContribution = 0;
        annual.push({ year });
      }
      yearContribution += flow;
      yearPeak = Math.max(yearPeak, nav);
      yearDrawdown = Math.min(yearDrawdown, nav / yearPeak - 1);
      lastNavBeforeYear = nav;
      dates.push(date);
      assets.push(asset);
      contributions.push(contributed);
      navs.push(nav);
      drawdowns.push(nav / peak - 1);
    }
    const finalYear = annual[annual.length - 1];
    finalYear.return = lastNav / yearStartNav - 1;
    finalYear.drawdown = yearDrawdown;
    finalYear.contribution = yearContribution;
    finalYear.asset = assets[assets.length - 1];
    const terminal = assets[assets.length - 1];
    const volatility = Math.sqrt(Math.max(0, (squaredSum - returnSum * returnSum / rows.length) / Math.max(1, rows.length - 1)) * 244);
    return { dates, assets, contributions, navs, drawdowns, annual, terminal, contributed,
      profit: terminal - contributed, cagr: Math.pow(lastNav, 244 / rows.length) - 1,
      xirr: calculateXirr(flows, dates[dates.length - 1], terminal), maxDrawdown, volatility, commission, tradeCount };
  }

  function calculateXirr(flows, end, terminal) {
    const start = Date.parse(flows[0][0]);
    const years = date => (Date.parse(date) - start) / 86400000 / 365.25;
    const npv = rate => terminal / Math.pow(1 + rate, years(end)) +
      flows.reduce((sum, [date, amount]) => sum + amount / Math.pow(1 + rate, years(date)), 0);
    let low = -0.99, high = 10;
    if (npv(low) < 0) return null;
    while (npv(high) > 0 && high < 1e8) high = high * 2 + 1;
    if (npv(high) > 0) return null;
    for (let iteration = 0; iteration < 90; iteration++) {
      const middle = (low + high) / 2;
      if (npv(middle) > 0) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { simulate };
    return;
  }

  const element = id => document.getElementById(id);
  const money = value => value.toLocaleString('zh-CN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  const percent = value => value == null ? '无法计算' : (value * 100).toFixed(2) + '%';
  let history, chart;
  function render() {
    if (!history) return;
    const initial = Number(element('calcInitial').value), monthly = Number(element('calcMonthly').value);
    const status = element('calcStatus');
    try {
      const result = simulate(history, initial, monthly);
      const metrics = [
        ['累计投入（元）', money(result.contributed)], ['期末资产（元）', money(result.terminal)],
        ['净盈利（元）', money(result.profit)], ['资金加权年化 XIRR', percent(result.xirr)],
        ['时间加权年化 CAGR', percent(result.cagr)], ['最大回撤', percent(result.maxDrawdown)],
        ['模拟成交', result.tradeCount + ' 笔'], ['佣金合计（元）', money(result.commission)]
      ];
      element('calcKpis').innerHTML = metrics.map(([label, value]) =>
        `<div class="kpi"><div class="l">${label}</div><div class="v">${value}</div></div>`).join('');
      element('calcResults').hidden = false;
      if (!chart) chart = new root.LineChart(element('calcChart'), { group: 'calculator', tooltip: index =>
        `<b>${result.dates[index]}</b><br>资产 ${money(result.assets[index])} 元<br>投入 ${money(result.contributions[index])} 元` });
      chart.opt.tooltip = index => `<b>${result.dates[index]}</b><br>资产 ${money(result.assets[index])} 元<br>投入 ${money(result.contributions[index])} 元`;
      chart.set({ x: result.dates, series: [
        { data: result.assets, color: '#4f8cff', label: '账户资产' },
        { data: result.contributions, color: '#8d99b3', dash: [4, 3], label: '累计投入' }
      ], yFmt: value => (value / 10000).toFixed(1) + '万' });
      element('calcAnnual').innerHTML = '<thead><tr><th>年份</th><th>时间加权收益</th><th>年内最大回撤</th><th>年末资产（元）</th><th>当年投入（元）</th></tr></thead><tbody>' +
        result.annual.map(row => `<tr><td>${row.year}</td><td>${percent(row.return)}</td><td>${percent(row.drawdown)}</td><td>${money(row.asset)}</td><td>${money(row.contribution)}</td></tr>`).join('') + '</tbody>';
      element('calcExplanation').innerHTML = `<p>累计投入 = ${money(initial)} 元 + ${result.dates.slice(1).filter((date, index) => date.slice(0, 7) !== result.dates[index].slice(0, 7)).length} 次 × ${money(monthly)} 元 = ${money(result.contributed)} 元。</p>` +
        `<p>净盈利 = 期末资产 ${money(result.terminal)} − 累计投入 ${money(result.contributed)} = ${money(result.profit)} 元。每日资产按 ETF 收盘价乘持仓份额再加现金计算。</p>` +
        `<p>追加资金按追加前单位净值折算份额，CAGR = 期末单位净值^(244 ÷ 交易日数) − 1。XIRR 按实际日期折现每笔投入和期末资产。最大回撤按单位净值相对历史高点计算。</p>` +
        '<p>沿用 H_BEST 轮动、波段和风控规则；按未复权开盘价模拟成交，单边滑点 2bp，佣金万分之五且最低 5 元，买入按 100 份整手。红利 ETF 现金分红计入现金，现金不计息。历史模拟不代表未来收益。</p>';
      status.textContent = '计算完成 · ' + result.dates.length.toLocaleString('zh-CN') + ' 个交易日';
    } catch (error) {
      status.textContent = error.message;
    }
  }
  async function init() {
    element('calcForm').addEventListener('submit', event => { event.preventDefault(); render(); });
    try {
      const response = await fetch('data/calculator-history.json');
      if (!response.ok) throw new Error('历史行情加载失败');
      const data = await response.json();
      if (data.version !== 1 || !Array.isArray(data.rows) || !data.rows.length) throw new Error('历史行情格式异常');
      history = data.rows;
      element('calcRange').textContent = history[0][0] + ' 至 ' + history[history.length - 1][0];
      element('calcSubmit').disabled = false;
      render();
    } catch (error) {
      element('calcStatus').textContent = error.message + '，请刷新页面重试。';
    }
  }
  init();
})(typeof window === 'undefined' ? globalThis : window);
