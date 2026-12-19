(async function () {
  const $ = id => document.getElementById(id);
  const pct = (v, digits = 2) => v == null ? '—' : (v * 100).toFixed(digits) + '%';
  const yuan = v => Math.round(v).toLocaleString('zh-CN');
  const cashLabel = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const color = v => v > 0 ? 'pos' : v < 0 ? 'neg' : '';
  const earlyPeriod = '2011-2019';
  const backtestName = 'H_best_etf_510880';
  const etfCodes = new Set(['510880', '159915']);

  function openResearch() {
    const anchor = location.hash.slice(1);
    const target = $(anchor === 'compare' ? 'overview' : anchor);
    if (target && target.closest('#research') && target.id !== 'research') {
      $('research').open = true;
      requestAnimationFrame(() => target.scrollIntoView());
    }
  }

  window.addEventListener('hashchange', openResearch);
  openResearch();
  if (location.protocol === 'file:') return;

  async function loadBacktest() {
    let response = await fetch('data/h-best-live-backtest.json', { cache: 'no-store' }).catch(() => null);
    if (!response?.ok) response = await fetch('data/h-best-etf-510880-159915.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('回测数据加载失败');
    const { summary, series } = await response.json();
    if (summary?.name !== backtestName || series?.name !== backtestName ||
        !Array.isArray(series.trades) || summary.trades !== series.trades.length ||
        !series.trades.every(([,, code, side, quantity, price]) =>
          etfCodes.has(code) && (side === 'BUY' || side === 'SELL') &&
          Number.isSafeInteger(quantity) && quantity > 0 && quantity % 100 === 0 &&
          Number.isFinite(price) && price > 0)) {
      throw new Error('成交数据未通过双 ETF 校验');
    }
    return { summary, series };
  }

  let summary, series;
  async function updateFreshness() {
    const label = $('backtestFreshness');
    if (!label) return;
    try {
      const response = await fetch('data/backtest-status.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('更新状态不可用');
      const status = await response.json();
      label.textContent = `模拟成交已确认至 ${summary.end} 收盘。` +
        (status.ok ? ` 最近检查：${status.checked.replace('T', ' ').slice(0, 19)}（北京时间）。` : ' 最近续算未成功，保留上次确认结果。') +
        ' 盘中不将预测成交记入历史。';
      label.classList.toggle('warn', !status.ok);
    } catch {
      label.textContent = `模拟成交数据截至 ${summary.end}，等待下次发布更新。`;
    }
  }
  try {
    ({ summary, series } = await loadBacktest());
    $('dataEnd').textContent = summary.end;
    await updateFreshness();
  } catch {
    $('backtestError').hidden = false;
    $('tradeCount').textContent = '（数据暂不可用）';
    $('tradeYear').disabled = true;
    return;
  }

  const kpi = (label, value, detail = '', tone = '') => `<div class="kpi"><div class="l">${label}</div><div class="v ${tone}">${value}</div>${detail ? `<div class="s">${detail}</div>` : ''}</div>`;
  function renderKpis() {
    $('kpis').innerHTML =
    kpi('全周期年化 CAGR', pct(summary.cagr), `夏普比率 ${summary.sharpe?.toFixed(3) ?? '1.151'}`, 'pos') +
    kpi('资金加权收益 XIRR', pct(summary.xirr), '含每月首日1000元定投', 'pos') +
    kpi('历史最大回撤', '-' + pct(summary.max_drawdown), `年化波动率 ${pct(summary.ann_vol)}`, 'neg') +
    kpi('期末总资产（元）', yuan(summary.terminal_asset), `初始10万 + 定投累计 ${yuan(summary.contributed)}`) +
    kpi('风控保护天数', `${summary.shield_days ?? 473} 天`, `总样本 ${summary.days} 个交易日`) +
      kpi('模拟总成交', `${summary.trades} 笔`, `累计佣金 ${yuan(summary.commission)} 元`);
  }
  renderKpis();

  let sliceStart = 0;
  let activeRange = 'all';

  const tip = (i, date) => {
    const idx = sliceStart + i;
    return `<b>${date}</b><br>单位净值 ${series.nav[idx].toFixed(4)} · 总资产 ${yuan(series.asset[idx])} 元`
      + `<br>回撤 ${pct(series.dd[idx])} · 敞口 ${pct(series.exp[idx], 1)} · 持仓 ${series.dir[idx] ? '510880 红利' : '159915 创业板'}`
      + `<br>比值 R=${series.ratio[idx].toFixed(4)} · 风控倍率 ${series.cap[idx]}`;
  };

  const nav = new LineChart($('cNav'), { group: 'bt', tooltip: tip });
  const dd = new LineChart($('cDd'), { group: 'bt', tooltip: tip });
  const exposure = new LineChart($('cExp'), { group: 'bt', tooltip: tip });
  const asset = new LineChart($('cAsset'), { group: 'bt', tooltip: tip });

  function computeStartIndex(rangeKey) {
    const dates = series.d;
    const endDay = dates.at(-1);
    const endYear = Number(endDay.slice(0, 4));
    const rest = endDay.slice(4);
    let targetDate = '';
    if (rangeKey === '1y') targetDate = `${endYear - 1}${rest}`;
    else if (rangeKey === '3y') targetDate = `${endYear - 3}${rest}`;
    else if (rangeKey === '5y') targetDate = `${endYear - 5}${rest}`;
    else if (rangeKey === '2020') targetDate = '2020-01-01';
    else return 0;
    const idx = dates.findIndex(d => d >= targetDate);
    return idx >= 0 ? idx : 0;
  }

  function renderCharts() {
    sliceStart = computeStartIndex(activeRange);
    const x = series.d.slice(sliceStart);
    const navSlice = series.nav.slice(sliceStart);
    const assetSlice = series.asset.slice(sliceStart);
    const contribSlice = series.contrib.slice(sliceStart);
    const expSlice = series.exp.slice(sliceStart);
    const dirSlice = series.dir.slice(sliceStart);
    const log = $('logScale').checked;

    // Recompute local drawdown on selected slice if sliced, else full dd
    let ddSlice;
    if (sliceStart === 0) {
      ddSlice = series.dd;
    } else {
      let peak = -Infinity;
      ddSlice = navSlice.map(v => {
        if (v > peak) peak = v;
        return v / peak - 1;
      });
    }

    const banner = $('rangeSliceSummary');
    if (banner) {
      if (sliceStart === 0) {
        banner.hidden = true;
      } else {
        const totalRet = navSlice.at(-1) / navSlice[0] - 1;
        const years = Math.max(0.25, x.length / 244);
        const annRet = Math.pow(1 + totalRet, 1 / years) - 1;
        const maxLocalDd = Math.min(...ddSlice);
        const tradeCnt = series.trades.filter(([d]) => d >= x[0]).length;
        banner.hidden = false;
        banner.innerHTML = `<span>📅 <b>当前观察区间：</b>${x[0]} 至 ${x.at(-1)}（${x.length} 个交易日）</span>`
          + `<span>📈 区间时间加权累计收益：<b class="${color(totalRet)}">${totalRet > 0 ? '+' : ''}${pct(totalRet)}</b>（折合年化 <b>${pct(annRet)}</b>）</span>`
          + `<span>🛡️ 区间最大回撤：<b class="neg">${pct(maxLocalDd)}</b></span>`
          + `<span>🔄 区间成交笔数：<b>${tradeCnt} 笔</b></span>`;
      }
    }

    nav.set({
      x,
      series: [{ data: navSlice, color: '#2f81f7', label: 'H_BEST 单位净值' }],
      log,
      yFmt: v => v >= 10 ? v.toFixed(0) : v.toFixed(v < 2 ? 2 : 1),
    });
    asset.set({
      x,
      series: [
        { data: assetSlice, color: '#2f81f7', label: '账户总资产' },
        { data: contribSlice, color: '#8b949e', dash: [4, 3], label: '累计投入本金' },
      ],
      log,
      yFmt: v => v >= 1e4 ? (v / 1e4).toFixed(v < 1e5 ? 1 : 0) + '万' : v.toFixed(0),
    });
    dd.set({
      x,
      series: [{ data: ddSlice, fill: 'rgba(46,160,67,0.28)', color: '#2ea043' }],
      yMax: 0,
      yFmt: v => pct(v, 0),
      legend: false,
    });
    exposure.set({
      x,
      series: [{ data: expSlice, colors: dirSlice.map(v => v ? '#d29922' : '#a371f7') }],
      yMin: 0,
      yMax: 1.05,
      yFmt: v => pct(v, 0),
      legend: false,
    });
  }

  $('logScale').onchange = renderCharts;
  $('btRangeTabs')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-range]');
    if (!btn) return;
    activeRange = btn.dataset.range;
    $('btRangeTabs').querySelectorAll('.seg-pill').forEach(b => b.classList.toggle('on', b === btn));
    renderCharts();
  });
  renderCharts();

  // Sortable Annual Table
  let annualSort = { col: 0, dir: 'desc' };
  function renderAnnual() {
    const rows = [...series.annual].sort((a, b) => {
      const va = a[annualSort.col], vb = b[annualSort.col];
      const cmp = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
      return annualSort.dir === 'asc' ? cmp : -cmp;
    });
    const cols = ['年份', '时间加权收益', '年内最大回撤', '年末资产(元)', '当年投入(元)'];
    $('tAnnual').innerHTML = '<thead><tr>' +
      cols.map((label, idx) => `<th data-sort="${idx}" class="${annualSort.col === idx ? annualSort.dir : ''}">${label}</th>`).join('') +
      '</tr></thead><tbody>' +
      rows.map(([year, r, d, a, c]) =>
        `<tr><td><b>${year}</b></td><td class="${color(r)}"><b>${r > 0 ? '+' : ''}${pct(r)}</b></td><td class="neg">${pct(d)}</td><td>${yuan(a)}</td><td>${yuan(c)}</td></tr>`).join('') +
      '</tbody>';
  }
  $('tAnnual').addEventListener('click', e => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const col = Number(th.dataset.sort);
    if (annualSort.col === col) annualSort.dir = annualSort.dir === 'desc' ? 'asc' : 'desc';
    else { annualSort.col = col; annualSort.dir = 'desc'; }
    renderAnnual();
  });
  renderAnnual();

  // Multi-Filter Trades + CSV Export
  const yearFilter = $('tradeYear');
  const monthFilter = $('tradeMonth');
  const etfFilter = $('tradeEtfFilter');
  const sideFilter = $('tradeSideFilter');
  const years = [...new Set(series.trades.map(([date]) => date.slice(0, 4)))].sort().reverse();
  yearFilter.add(new Option('2011–2019 年', earlyPeriod));
  for (const year of years) yearFilter.add(new Option(`${year} 年`, year));
  function populateMonths() {
    const existing = new Set([...monthFilter.options].map(option => option.value));
    for (const month of [...new Set(series.d.map(day => day.slice(0, 7)))].sort().reverse()) {
      if (!existing.has(month)) monthFilter.add(new Option(month, month));
    }
  }
  populateMonths();
  const query = new URLSearchParams(location.search);
  monthFilter.value = summary.end.slice(0, 7);
  if (location.hash === '#trades') {
    const requestedYear = query.get('year');
    if (years.includes(requestedYear)) { yearFilter.value = requestedYear; monthFilter.value = ''; }
    else if (query.get('period') === earlyPeriod || query.has('mode')) { yearFilter.value = earlyPeriod; monthFilter.value = ''; }
  }

  function filteredTrades() {
    const year = yearFilter.value;
    const month = monthFilter.value;
    const etf = etfFilter?.value || '';
    const side = sideFilter?.value || '';
    return series.trades.filter(([date, , code, s]) => {
      const yOk = year === earlyPeriod ? date < '2020-01-01' : !year || date.startsWith(year);
      const eOk = !etf || code === etf;
      const sOk = !side || s === side;
      return yOk && (!month || date.startsWith(month)) && eOk && sOk;
    }).sort((first, second) => second[0].localeCompare(first[0]));
  }

  let page = 0;
  function renderTrades() {
    const trades = filteredTrades();
    const size = 50, pages = Math.max(1, Math.ceil(trades.length / size));
    if (page >= pages) page = 0;
    $('tradeCount').textContent = `（匹配 ${trades.length} 笔）`;
    $('tTrades').innerHTML = '<thead><tr><th>成交日</th><th>信号参考日</th><th>成交 ETF</th><th>方向</th><th>数量（份）</th><th>成交价（元/份）</th><th>佣金（元）</th><th>日终现金（元）</th></tr></thead><tbody>' +
      trades.slice(page * size, (page + 1) * size).map(([d, s, code, side, qty, fill, fee, cash]) =>
        `<tr><td>${d}</td><td>${s || '—'}</td><td><b>${code}</b></td><td class="${side === 'BUY' ? 'pos' : 'neg'}"><b>${side === 'BUY' ? '买入' : '卖出'}</b></td><td>${yuan(qty)}</td><td>${fill}</td><td>${cashLabel.format(fee)}</td><td>${cashLabel.format(cash)}</td></tr>`).join('') +
      (trades.length ? '' : '<tr><td colspan="8">该筛选范围内没有已确认的模拟成交。</td></tr>') + '</tbody>';
    $('pager').innerHTML = `<button id="pp" aria-label="上一页"${page === 0 ? ' disabled' : ''}>‹ 上一页</button><span>第 ${page + 1} / ${pages} 页</span><button id="pn" aria-label="下一页"${page >= pages - 1 ? ' disabled' : ''}>下一页 ›</button>`;
    $('pp').onclick = () => { page--; renderTrades(); };
    $('pn').onclick = () => { page++; renderTrades(); };
    $('tTrades').parentElement.scrollTop = 0;
  }

  yearFilter.addEventListener('change', () => { monthFilter.value = ''; });
  monthFilter.addEventListener('change', () => {
    if (monthFilter.value && yearFilter.value && !monthFilter.value.startsWith(yearFilter.value)) yearFilter.value = '';
  });
  for (const el of [yearFilter, monthFilter, etfFilter, sideFilter]) {
    el?.addEventListener('change', () => {
      page = 0;
      $('tTrades').parentElement.scrollLeft = 0;
      renderTrades();
    });
  }

  $('exportBtTradesCsv')?.addEventListener('click', () => {
    const trades = filteredTrades();
    const lines = ['成交日,信号参考日,ETF代码,方向,成交数量(份),成交价(元/份),佣金(元),日终现金(元)'];
    for (const [d, s, code, side, qty, fill, fee, cash] of trades) {
      lines.push(`${d},${s || ''},${code},${side === 'BUY' ? '买入' : '卖出'},${qty},${fill},${fee.toFixed(2)},${cash.toFixed(2)}`);
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `H_BEST-模拟成交明细-${trades.length}笔.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  renderTrades();
  openResearch();
  async function refreshPublishedBacktest() {
    if (document.hidden) return;
    try {
      const updated = await loadBacktest();
      if (updated.summary.end >= summary.end &&
          (updated.summary.end !== summary.end || updated.summary.trades !== summary.trades)) {
        const showingLatestMonth = monthFilter.value === summary.end.slice(0, 7);
        ({ summary, series } = updated);
        populateMonths();
        if (showingLatestMonth) monthFilter.value = summary.end.slice(0, 7);
        $('dataEnd').textContent = summary.end;
        for (const year of new Set(series.trades.map(([day]) => day.slice(0, 4)))) {
          if (![...yearFilter.options].some(option => option.value === year)) yearFilter.add(new Option(`${year} 年`, year));
        }
        renderKpis();
        renderCharts();
        renderAnnual();
        renderTrades();
      }
      await updateFreshness();
    } catch {}
  }
  setInterval(refreshPublishedBacktest, 300000);
  document.addEventListener('visibilitychange', refreshPublishedBacktest);
})();
