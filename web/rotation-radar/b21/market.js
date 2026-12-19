(() => {
  const $ = id => document.getElementById(id);
  const feedMode = document.querySelector('meta[name="b21h-market"]')?.content || 'local';
  const cloudClock = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const SH = 'sh000001', SZ = 'sz399001', CHI = 'sz399006', DIV = 'sh000922';
  const ETFs = ['sz159915', 'sh510880'];
  const broad = [SH, SZ, 'sh000300', CHI, 'sh000688', 'sh000905', 'sh000852', DIV];
  const sectors = ['sh000931', 'sh000932', 'sh000933', 'sh000934', 'sh000935', 'sh000936', 'sh000928', 'sh000930'];
  const weights = [
    'hkHSTECH',
    'sz300750', 'sz300308', 'sz300502', 'sz300760', 'sz300124', 'sz300059',
    'sh600900', 'sh601088', 'sh601398', 'sh601857', 'sh601006', 'sh601225',
    'hk00700', 'hk00981', 'hk03690', 'hk01810',
  ];
  const labels = ['创业板 ETF 159915', '上证红利 ETF 510880'];
  const indexLabels = ['创业板指', '中证红利指数'];
  const strategy = 'H_best';
  const swingText = ['', '触发波段止盈', '回落触发波段回补', '触发防踏空回补'];

  const fmt = (n, digits = 2) => Number.isFinite(n)
    ? n.toLocaleString('zh-CN', {minimumFractionDigits: digits, maximumFractionDigits: digits}) : '—';
  const percent = (n, digits = 2) => Number.isFinite(n) ? `${fmt(n * 100, digits)}%` : '—';
  const signed = n => Number.isFinite(n) ? `${n > 0 ? '+' : ''}${percent(n)}` : '—';
  const pp = n => `${n > 0 ? '+' : ''}${fmt(n * 100)} 个百分点`;
  const color = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
  const amount = n => Number.isFinite(n) && n > 0 ? `${fmt(n / 1e8, 1)} 亿` : '—';
  const scale = [1, 2, 3];
  const trendColors = ['#a371f7', '#d29922', '#2f81f7'];
  const trendNames = ['创业板指', '中证红利', '上证指数'];
  const tile = (label, value, detail, tone = '') => `<div class="market-tile">
    <span>${label}</span><strong class="${tone}">${value}</strong><small>${detail}</small></div>`;
  const finding = (title, detail) => `<article class="finding"><h3>${title}</h3><p>${detail}</p></article>`;
  const quote = (n, digits) => Number.isFinite(n) ? fmt(n, digits) : '—';

  const trend = new LineChart($('marketTrend'), {group: 'market', tooltip: (i, day) =>
    `<b>${day}</b><br>` + (trend.data?.series || []).map(s => `${s.label} ${fmt(s.data[i])}`).join('<br>')});

  let lastReport;
  let loading = false;
  let exposurePlan = null;
  let exposureContext = '';
  let marketCategory = 'core';
  let marketSort = { key: null, dir: 'desc' };
  let dailyWindowDays = 5;
  let trendWindowDays = 20;

  // Global Theme & Density State
  function syncThemeUI() {
    const theme = document.documentElement.dataset.theme || 'light';
    const btn = $('themeToggleBtn');
    if (btn) btn.textContent = theme === 'light' ? '🌙 深色模式' : '☀️ 浅色纸面';
    const density = document.documentElement.dataset.density || 'comfortable';
    const dBtn = $('densityToggleBtn');
    if (dBtn) dBtn.textContent = density === 'compact' ? '标准密度' : '紧凑密度';
  }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('b21h-theme', next); } catch {}
    syncThemeUI();
    document.dispatchEvent(new CustomEvent('b21h:theme-change', { detail: next }));
  }

  function toggleDensity() {
    const next = document.documentElement.dataset.density === 'compact' ? 'comfortable' : 'compact';
    document.documentElement.dataset.density = next;
    try { localStorage.setItem('b21h-density', next); } catch {}
    syncThemeUI();
    document.dispatchEvent(new CustomEvent('b21h:theme-change'));
  }

  syncThemeUI();
  if ($('themeToggleBtn')) $('themeToggleBtn').onclick = toggleTheme;
  if ($('densityToggleBtn')) $('densityToggleBtn').onclick = toggleDensity;

  // Global Polling Controller
  let pollEnabled = true;
  let pollIntervalMs = 30000;
  try {
    const savedPoll = localStorage.getItem('b21h-poll-enabled');
    if (savedPoll === 'false') pollEnabled = false;
    const savedMs = Number(localStorage.getItem('b21h-poll-ms'));
    if ([15000, 30000, 60000].includes(savedMs)) pollIntervalMs = savedMs;
  } catch {}
  if ($('pollIntervalSelect')) $('pollIntervalSelect').value = String(pollIntervalMs);

  let nextPollAt = Date.now() + pollIntervalMs;

  function syncPollUI() {
    const sec = Math.round(pollIntervalMs / 1000);
    const remain = Math.max(0, Math.ceil((nextPollAt - Date.now()) / 1000));
    const gBtn = $('globalPollToggle');
    const iBtn = $('intelPollPillBtn');
    if (gBtn) {
      gBtn.setAttribute('aria-pressed', String(pollEnabled));
      gBtn.textContent = pollEnabled ? `⏱ 自动轮询: 开启 (${remain}s)` : '⏸ 自动轮询: 已暂停';
    }
    if (iBtn) {
      iBtn.setAttribute('aria-pressed', String(pollEnabled));
      iBtn.textContent = pollEnabled ? `⏱ ${sec}秒行情轮询: 开启` : `⏸ ${sec}秒行情轮询: 已暂停`;
    }
  }

  function setPollEnabled(next) {
    pollEnabled = next;
    nextPollAt = Date.now() + pollIntervalMs;
    try { localStorage.setItem('b21h-poll-enabled', String(pollEnabled)); } catch {}
    syncPollUI();
  }

  if ($('globalPollToggle')) $('globalPollToggle').onclick = () => setPollEnabled(!pollEnabled);
  if ($('intelPollPillBtn')) $('intelPollPillBtn').onclick = () => setPollEnabled(!pollEnabled);
  if ($('pollIntervalSelect')) {
    $('pollIntervalSelect').onchange = e => {
      pollIntervalMs = Number(e.target.value) || 30000;
      nextPollAt = Date.now() + pollIntervalMs;
      try { localStorage.setItem('b21h-poll-ms', String(pollIntervalMs)); } catch {}
      syncPollUI();
    };
  }

  setInterval(() => {
    if (!document.hidden && pollEnabled && Date.now() >= nextPollAt) {
      nextPollAt = Date.now() + pollIntervalMs;
      refresh();
    }
    syncPollUI();
  }, 1000);

  // Scroll-Spy Navigation
  const navLinks = [...document.querySelectorAll('#mainTabsNav a')];
  const sectionTargets = navLinks.map(a => $(a.getAttribute('href')?.slice(1))).filter(Boolean);
  if ('IntersectionObserver' in window && sectionTargets.length) {
    const obs = new IntersectionObserver(entries => {
      const visible = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) {
        const id = visible[0].target.id;
        navLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === `#${id}`));
      }
    }, { rootMargin: '-130px 0px -60% 0px', threshold: 0.02 });
    sectionTargets.forEach(sec => obs.observe(sec));
  }

  // Keyboard shortcuts (R = refresh, T = theme)
  document.addEventListener('keydown', e => {
    if (e.target.matches('input, select, textarea, [contenteditable]')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'r' || e.key === 'R') { e.preventDefault(); refresh(); }
    if (e.key === 't' || e.key === 'T') { e.preventDefault(); toggleTheme(); }
  });

  function cloudFreshness(report) {
    const now = new Date();
    const local = Object.fromEntries(cloudClock.formatToParts(now).map(({type, value}) => [type, value]));
    const today = `${local.year}-${local.month}-${local.day}`;
    const time = `${local.hour}:${local.minute}`;
    const age = now - new Date(report.checked);
    let phase = report.phase;
    if (report.today === today && phase !== '休市') {
      if (time < '09:30') phase = '开盘前';
      else if (time < '11:30' || (time >= '13:00' && time < '15:00')) phase = '盘中';
      else if (time < '13:00') phase = '午间休市';
      else phase = '收盘后';
    }
    const weekday = ![0, 6].includes(new Date(`${today}T12:00:00Z`).getUTCDay());
    const expired = !Number.isFinite(age) || (weekday && time >= '09:40' &&
      (report.today !== today || (!report.closed && phase !== '休市' &&
        ((phase === '盘中' && age > 18 * 60000) || (phase === '收盘后' && time >= '15:22')))));
    return {...report, today, phase, stale: report.stale || expired, source: 'snapshot'};
  }

  function marketTotals(rows, breadth) {
    const parts = [SH, SZ].map(code => breadth?.[code]).filter(Boolean);
    const counts = parts.length === 2 ? parts[0].map((n, i) => n + parts[1][i]) : null;
    const turnover = [rows[SH]?.amount, rows[SZ]?.amount];
    return {counts, turnover: turnover.every(n => n > 0) ? turnover[0] + turnover[1] : null};
  }

  function updateGlobalBadges(report) {
    const pill = $('globalLiveBadge');
    if (!pill) return;
    const {offline, stale, closed, day, today, phase, time} = report;
    const state = offline || stale ? 'alert' : closed ? 'close' : 'live';
    pill.dataset.state = state;
    const textSpan = pill.querySelector('span');
    if (offline) textSpan.textContent = `离线快照 · ${day || '待连接'}`;
    else if (stale) textSpan.textContent = `行情延迟 · ${day || ''} ${time || ''}`.trim();
    else if (closed) textSpan.textContent = `收盘已确认 · ${day}`;
    else textSpan.textContent = `${phase === '盘中' ? '盘中实时跳动' : phase} · ${time || ''}`.trim();
  }

  function activeSymbolList() {
    if (marketCategory === 'sectors') return sectors;
    if (marketCategory === 'weights') return weights;
    if (marketCategory === 'all') return [...broad, ...ETFs, ...sectors, ...weights];
    return [...broad, ...ETFs];
  }

  function renderQuoteRows(report) {
    const {rows} = report;
    const list = activeSymbolList();
    let entries = list.map(code => ({ code, row: rows[code] })).filter(item => item.row || ETFs.includes(item.code));
    if (marketSort.key) {
      const k = marketSort.key;
      const mul = marketSort.dir === 'asc' ? 1 : -1;
      entries = [...entries].sort((a, b) => {
        if (!a.row) return 1;
        if (!b.row) return -1;
        if (k === 'name') return a.row.name.localeCompare(b.row.name, 'zh-CN') * mul;
        const map = {
          close: r => r.bar?.[1],
          change: r => r.change,
          open: r => r.bar?.[0],
          high: r => r.bar?.[2],
          low: r => r.bar?.[3],
          location: r => r.location,
          amount: r => r.amount,
        };
        const va = map[k]?.(a.row) ?? -Infinity;
        const vb = map[k]?.(b.row) ?? -Infinity;
        return (va - vb) * mul;
      });
    }

    $('marketRows').innerHTML = entries.map(({ code, row }) => {
      if (!row) {
        return `<tr><th scope="row">${labels[ETFs.indexOf(code)]}</th><td colspan="7" class="quiet">等待同日 ETF 报价</td></tr>`;
      }
      const [o, c, h, l] = row.bar;
      const digits = ETFs.includes(code) ? 3 : 2;
      const locPct = Number.isFinite(row.location) ? Math.max(0, Math.min(100, row.location * 100)) : null;
      const locCell = locPct === null ? '—' : `<div class="range-bar-wrap"><span class="quiet-xs">${Math.round(locPct)}%</span><span class="range-track"><i class="range-dot" style="left:${locPct}%"></i></span></div>`;
      const isHk = code.startsWith('hk');
      const amtText = row.amount > 0 ? `${fmt(row.amount / 1e8, 1)} ${isHk ? '亿港元' : '亿'}` : '—';
      return `<tr>
        <th scope="row">${row.name} <span>${row.code}</span></th>
        <td>${fmt(c, digits)}</td>
        <td class="${color(row.change)}"><b>${signed(row.change)}</b></td>
        <td>${fmt(o, digits)}</td>
        <td>${fmt(h, digits)}</td>
        <td>${fmt(l, digits)}</td>
        <td class="range-cell">${locCell}</td>
        <td>${amtText}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="8" class="quiet" style="text-align:center">暂无该分类实时报价数据</td></tr>';
  }

  function renderMarket(report) {
    const {rows, day, breadth, closed, offline, stale, today, phase} = report;
    const status = offline ? '行情连接异常' : stale ? '行情延迟' : closed ? '收盘已确认'
      : day !== today ? '最近报价' : phase === '收盘后' ? '收盘待确认' : phase;
    $('marketStatus').textContent = status;
    $('marketStatus').dataset.state = offline || stale ? 'alert' : closed ? 'close' : 'live';
    $('marketTime').textContent = [day, report.time, '北京时间'].filter(Boolean).join(' · ');
    $('priceHeading').textContent = closed ? '收盘 / 最新' : '最新';
    if (offline || stale) {
      $('marketNotice').textContent = '当前行情未能及时更新。以下按所示报价时间或最后可用日线展示。';
    } else if (day !== today) {
      $('marketNotice').textContent = `${today} ${phase} · 显示最近交易日的${closed ? '收盘数据' : '可用报价'}。`;
    } else {
      $('marketNotice').textContent = closed ? '基准与信号指数日线已核对，ETF、行业与观察样本显示当日最新报价。'
        : '涨跌、成交额和指数比值随盘中行情变动。待 15:05 日线交叉确认后生成当日正式收盘信号。';
    }
    const fetched = report.checked?.slice(11, 19);
    if (report.source === 'direct' && fetched) $('marketNotice').textContent += ` 直连行情 · ${fetched} 取数。`;
    if (report.source === 'snapshot' && fetched) $('marketNotice').textContent += ` 云端快照 · ${fetched} 取数。`;
    const {counts, turnover} = marketTotals(rows, breadth);
    const [up, flat, down] = counts || [];
    const r = rows[CHI] && rows[DIV] ? rows[CHI].bar[1] / rows[DIV].bar[1] : null;
    $('marketMetrics').innerHTML = [SH, CHI, DIV].map(code => {
      const row = rows[code];
      const name = {[SH]: '上证指数', [CHI]: '创业板指 (信号分子)', [DIV]: '中证红利 (信号分母)'}[code];
      return tile(name, quote(row?.bar[1], 2), signed(row?.change), color(row?.change));
    }).join('') + tile('沪深两市成交额', amount(turnover), counts ? `涨 ${fmt(up, 0)} · 平 ${fmt(flat, 0)} · 跌 ${fmt(down, 0)}` : '沪深 A 股家数待更新')
      + tile('创业板 ÷ 红利 (R)', fmt(r, 4), closed ? '价格指数收盘比值' : '价格指数盘中即时比值');
    renderQuoteRows(report);
  }

  function renderTrendChart(report) {
    const allPoints = report?.trend || [];
    const points = allPoints.slice(-trendWindowDays);
    $('marketTrend').hidden = points.length < 2;
    $('trendNote').textContent = points.length >= 2
      ? `已确认收盘归一化对比 · ${points[0][0]} 至 ${points.at(-1)[0]}（共 ${points.length} 个交易日）`
      : '等待同日收盘历史。';
    if (points.length >= 2) {
      trend.set({x: points.map(r => r[0]), daily: true, series: scale.map((column, i) => ({
        data: points.map(r => r[column] / points[0][column] * 100), label: trendNames[i], color: trendColors[i],
      }))});
    }
  }

  function renderReview(report) {
    const {rows, day, closed} = report;
    const {counts, turnover} = marketTotals(rows, report.breadth);
    const indices = broad.map(s => rows[s]).filter(Boolean).sort((a, b) => b.change - a.change);
    const industries = sectors.map(s => rows[s]).filter(Boolean).sort((a, b) => b.change - a.change);
    const sh = rows[SH], chi = rows[CHI], div = rows[DIV];
    $('reviewDate').textContent = `${day} · ${closed ? '收盘复盘' : '盘中观察'}`;
    const [up, flat, down] = counts || [];
    const most = indices[0], least = indices.at(-1);
    let marketView = indices.length > 1
      ? `所跟踪的 ${indices.length} 个宽基指数中，${indices.filter(r => r.change > 0).length} 个上涨，${indices.filter(r => r.change < 0).length} 个下跌。最强为${most.name}（${signed(most.change)}），最弱为${least.name}（${signed(least.change)}），首尾极差 ${fmt((most.change - least.change) * 100)} 个百分点。`
      : '同日指数报价覆盖不足，暂缺整体方向判断。';
    if (sh && Number.isFinite(sh.location)) {
      marketView += `上证指数开盘较昨收 ${signed(sh.gap)}，开盘至${closed ? '收盘' : '最新'} ${signed(sh.from_open)}，日内振幅 ${percent(sh.range)}，处于日内高低区间的 ${percent(sh.location, 0)} 分位。`;
    }

    let breadthView = counts ? `沪深 A 股上涨 ${fmt(up, 0)} 只、平盘 ${fmt(flat, 0)} 只、下跌 ${fmt(down, 0)} 只，赚钱效应（上涨占比）${percent(up / (up + flat + down), 1)}。`
      : '沪深涨跌家数尚未同时取得。';
    if (turnover) {
      const fraction = rows[SH].amount / turnover;
      breadthView += `两市${closed ? '全天' : '截至当前'}成交额合计 ${amount(turnover)}元（约 ${fmt(turnover / 1e12, 2)} 万亿元），沪市占 ${percent(fraction, 1)}。`;
      if (closed && report.prior_amount > 0) breadthView += `较上一交易日全天 ${signed(turnover / report.prior_amount - 1)}。`;
    }

    let styleView = '两只策略指数报价尚未齐全。';
    if (chi && div) {
      const spread = chi.change - div.change;
      const relative = (chi.bar[1] / div.bar[1]) / (chi.prev / div.prev) - 1;
      styleView = `创业板指 ${signed(chi.change)}，中证红利 ${signed(div.change)}，成长相对红利超额收益为 ${pp(spread)}，比值 R 较昨收变动 ${signed(relative)}。`;
      if (chi.five != null && div.five != null) styleView += `近 5 日创业板 ${signed(chi.five)}，中证红利 ${signed(div.five)}。`;
      const relativeEtfs = ETFs.map((code, index) => rows[code]
        && `${code.slice(2)} 较${indexLabels[index]} ${pp(rows[code].change - [chi, div][index].change)}`).filter(Boolean);
      if (relativeEtfs.length) styleView += `ETF 跟踪偏差：${relativeEtfs.join('，')}。`;
    }

    const levels = [sh, chi, div].filter(r => r?.ma20 != null).map(r =>
      `${r.name}${r.bar[1] >= r.ma20 ? '站上' : '低于'} 20 日均线 ${fmt(r.ma20)}（偏离 ${signed(r.bar[1] / r.ma20 - 1)}），前 5 日波动区间 ${fmt(r.prior_low)}–${fmt(r.prior_high)}。`);
    $('marketReview').innerHTML = finding('指数强弱与日内重心', marketView)
      + finding('市场广度与量能水位', breadthView)
      + finding('创/红双主线剪刀差', styleView)
      + finding('20日均线与箱体锚点', levels.join(' ') || '等待足够的连续日线以计算均线与区间。');

    const max = Math.max(0.01, ...industries.map(row => Math.abs(row.change)));
    $('marketSectors').innerHTML = industries.length ? industries.map(row =>
      `<div class="sector-row"><span>${row.name}</span><span class="sector-track"><i class="${color(row.change)}"
      style="width:${Math.abs(row.change) / max * 100}%"></i></span><b class="${color(row.change)}">${signed(row.change)}</b></div>`).join('')
      : '<p class="note">同日行业指数报价暂缺。</p>';

    renderTrendChart(report);
  }

  function nextEvents(plan) {
    const items = [];
    if (plan.rotate) items.push(`月末轮动至${labels[plan.direction]}`);
    else if (plan.month_start) items.push('月初核对原方向配置');
    if (plan.trigger) items.push('风控计数重置为 45 个交易日');
    else if (plan.cap_changed) items.push(plan.cap < 1 ? '进入风控期' : '风控期结束');
    if (plan.swing) items.push(swingText[plan.swing]);
    return items;
  }

  function renderSignalGauges(report, context) {
    const wrap = $('signalGauges');
    if (!wrap) return;
    if (!context?.state) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const {state, risk, ratio, close} = context;
    const liveR = report?.rows?.[CHI] && report?.rows?.[DIV]
      ? report.rows[CHI].bar[1] / report.rows[DIV].bar[1] : ratio;

    // Gauge 1: R Corridor (map 0.22..0.78 -> 0..100%)
    const rMin = 0.22, rMax = 0.78;
    const posPct = v => Math.max(2, Math.min(98, (v - rMin) / (rMax - rMin) * 100));
    const lowX = posPct(0.325), highX = posPct(0.650), curX = posPct(liveR ?? ratio);

    // Gauge 2: Swing Anchor
    const curClose = (state.direction === 0 ? report?.rows?.[CHI]?.bar?.[1] : report?.rows?.[DIV]?.bar?.[1]) ?? close;
    let swingTitle, swingRight, swingFillPct, swingFoot;
    if (state.invested && state.anchor > 0) {
      const targetPt = 1.17 * state.anchor;
      const gainRatio = curClose / state.anchor;
      swingTitle = `波段止盈进度 (${indexLabels[state.direction]})`;
      swingRight = `${fmt(gainRatio * 100, 1)}% / 117.0%`;
      swingFillPct = Math.max(4, Math.min(100, ((gainRatio - 0.90) / (1.17 - 0.90)) * 100));
      swingFoot = `锚点 ${fmt(state.anchor)} · 当前 ${fmt(curClose)} · 止盈线 ${fmt(targetPt)}`;
    } else if (!state.invested && state.sold > 0) {
      const ratioSold = curClose / state.sold;
      swingTitle = `波段回补观察 (${indexLabels[state.direction]})`;
      swingRight = `${fmt(ratioSold * 100, 1)}% (≤97.5% 或 ≥103%)`;
      swingFillPct = Math.max(4, Math.min(100, ((ratioSold - 0.95) / 0.10) * 100));
      swingFoot = `减仓参照 ${fmt(state.sold)} · 回落买回 ${fmt(0.975 * state.sold)} / 突破买回 ${fmt(1.03 * state.sold)}`;
    } else {
      swingTitle = '波段仓状态';
      swingRight = state.invested ? '满波段启用' : '波段休息';
      swingFillPct = state.invested ? 60 : 20;
      swingFoot = '按当前方向信号指数跟踪';
    }

    // Gauge 3: Volatility Percentile
    const curRank = risk?.[state.direction]?.rank ?? 0;
    const otherIdx = state.direction === 1 ? 0 : 1;
    const otherRank = risk?.[otherIdx]?.rank;
    const rankPct = Math.max(2, Math.min(100, curRank * 100));

    wrap.innerHTML = `
      <div class="gauge-card">
        <div class="gauge-head"><span>轮动比值走廊 R (创÷红)</span><strong>${fmt(liveR ?? ratio, 4)}</strong></div>
        <div class="gauge-track">
          <span class="gauge-zone" style="left:0;width:${lowX}%;background:var(--pos)"></span>
          <span class="gauge-zone" style="left:${lowX}%;width:${highX - lowX}%;background:var(--accent)"></span>
          <span class="gauge-zone" style="left:${highX}%;width:${100 - highX}%;background:var(--neg)"></span>
          <i class="gauge-marker" style="left:${curX}%" title="当前 R"></i>
        </div>
        <div class="gauge-labels"><span>&lt;0.325 切创业板</span><span>延续走廊</span><span>&gt;0.650 切红利</span></div>
      </div>
      <div class="gauge-card">
        <div class="gauge-head"><span>${swingTitle}</span><strong>${swingRight}</strong></div>
        <div class="gauge-track"><div class="gauge-fill" style="width:${swingFillPct}%"></div></div>
        <div class="gauge-labels"><span>${swingFoot}</span></div>
      </div>
      <div class="gauge-card">
        <div class="gauge-head"><span>持仓方向 500日波动率分位</span><strong class="${curRank >= 0.95 ? 'pos' : ''}">${percent(curRank, 1)}</strong></div>
        <div class="gauge-track"><div class="gauge-fill" style="width:${rankPct}%;background:${curRank >= 0.99 ? 'var(--pos)' : curRank >= 0.90 ? 'var(--warn)' : 'var(--neg)'}"></div></div>
        <div class="gauge-labels"><span>风控线 ≥99.0% (降仓至25%)</span><span>对照${indexLabels[otherIdx]}: ${otherRank != null ? percent(otherRank, 1) : '—'}</span></div>
      </div>
    `;
  }

  function renderRebalanceCalc() {
    const out = $('rebalanceResult');
    if (!out) return;
    const model = lastReport?.model?.strategy === strategy ? lastReport.model : null;
    if (!model?.state) {
      out.textContent = '等待策略状态机确认后自动计算整手调仓份额…';
      return;
    }
    const activePlan = model.plan || model.state;
    const targetDir = activePlan.direction; // 0 -> 159915, 1 -> 510880
    const targetExp = activePlan.target ?? (activePlan.cap * (activePlan.invested ? 1 : 0.5));
    const px510880 = lastReport?.rows?.sh510880?.bar?.[1];
    const px159915 = lastReport?.rows?.sz159915?.bar?.[1];
    if (!Number.isFinite(px510880) || !Number.isFinite(px159915)) {
      out.textContent = '正在等待 510880 与 159915 实时价格以试算整手份额…';
      return;
    }
    const cashVal = Math.max(0, Number($('calcCash')?.value) || 0);
    const hold510880 = Math.max(0, Math.floor(Number($('calcHold510880')?.value) || 0));
    const hold159915 = Math.max(0, Math.floor(Number($('calcHold159915')?.value) || 0));
    const totalAsset = cashVal + hold510880 * px510880 + hold159915 * px159915;
    if (totalAsset <= 0) {
      out.textContent = '请输入大于 0 的可用现金或当前 ETF 持仓份额。';
      return;
    }
    const targetCode = targetDir === 0 ? '159915' : '510880';
    const otherCode = targetDir === 0 ? '510880' : '159915';
    const targetPx = targetDir === 0 ? px159915 : px510880;
    const curTargetShares = targetDir === 0 ? hold159915 : hold510880;
    const curOtherShares = targetDir === 0 ? hold510880 : hold159915;

    const desiredValue = totalAsset * targetExp;
    const desiredShares = Math.floor(desiredValue / targetPx / 100) * 100;
    const deltaTarget = desiredShares - curTargetShares;
    const actions = [];
    if (curOtherShares > 0) actions.push(`先卖出全部 <b>${otherCode}</b> 共 <b>${fmt(curOtherShares, 0)} 份</b>`);
    if (deltaTarget > 0) actions.push(`买入 <b>${targetCode}</b> 共 <b>${fmt(deltaTarget, 0)} 份</b>（${deltaTarget / 100} 手，参考价 ${fmt(targetPx, 3)} 元）`);
    else if (deltaTarget < 0) actions.push(`卖出 <b>${targetCode}</b> 共 <b>${fmt(Math.abs(deltaTarget), 0)} 份</b>`);
    else actions.push(`<b>${targetCode}</b> 整手目标份额与当前一致（${fmt(desiredShares, 0)} 份），无需变动`);

    const postEtfVal = desiredShares * targetPx;
    const postExp = postEtfVal / totalAsset;
    out.innerHTML = `账户估算总资产 <b>${fmt(totalAsset, 2)} 元</b> · 模型目标 <b>${labels[targetDir]} (${percent(targetExp, targetExp === 0.125 ? 1 : 0)})</b><br>`
      + `👉 试算指令：${actions.join('，')}。调仓后预计持有 ${fmt(desiredShares, 0)} 份（敞口 ${percent(postExp, 1)}，预留现金约 ${fmt(totalAsset - postEtfVal, 2)} 元）。`;
  }

  function renderExposure(plan) {
    const context = plan ? `${plan.date}/${plan.basis}` : '';
    if (context && exposureContext !== context) {
      $('actualExposure').value = '';
      exposureContext = context;
    }
    exposurePlan = plan;
    $('exposureCheck').hidden = !plan;
    const input = $('actualExposure');
    const result = $('exposureResult');
    if (!plan || !input.value) {
      result.textContent = '';
      return;
    }
    const actual = input.valueAsNumber;
    if (!Number.isFinite(actual) || actual < 0 || actual > 100) {
      result.textContent = '请输入 0 到 100 之间的数值。';
      return;
    }
    const difference = actual / 100 - plan.target;
    const comparison = `与 ${plan.date} 模型目标相差 ${pp(difference)}。`;
    const shield = plan.cap < 1 ? (difference > 0.025 + 1e-12
      ? '⚠️ 实际敞口超过风控目标 2.5 个百分点，需复核开盘偏离并减仓。'
      : '✅ 实际敞口处于风控偏离容忍范围内。') : '';
    result.textContent = comparison + shield;
  }

  function triggerChecks(context) {
    const {state, risk, ratio, plan, close} = context;
    const direction = indexLabels[state.direction];
    const rank = risk[state.direction].rank;
    const rankText = rank == null ? '波动历史不足，等待完整分位。' : rank >= 0.99
      ? `${direction}分位 ${percent(rank, 1)}，达到 99% 风控线。条件经收盘确认后，风控倍率为 25%，有效期从下一交易日起计 45 个交易日。`
      : `${direction}分位 ${percent(rank, 1)}，距 99% 风控线 ${fmt((0.99 - rank) * 100, 1)} 个百分点。现有风控剩余 ${state.cooldown} 个交易日。`;
    const bounds = ratio < 0.325 ? '低于下界 (成长极值)' : ratio > 0.650 ? '高于上界 (红利占优)' : '处于 0.325–0.650 延续走廊';
    const distance = ratio >= 0.325 && ratio <= 0.650
      ? `距下界 0.325 差 ${fmt(ratio - 0.325, 4)}，距上界 0.650 差 ${fmt(0.650 - ratio, 4)}。` : '';
    const cycle = !plan ? '下一交易日尚待确认。' : plan.month_start ? '⚠️ 本次收盘为月末轮动判定窗口！'
      : '本次收盘处于月内，严守纪律沿用现有方向。';
    const takeProfit = 1.17 * state.anchor, retrace = 0.975 * state.sold, resume = 1.03 * state.sold;
    const swing = state.invested
      ? `${direction}确认收盘 ${fmt(close)} 点（锚点 ${fmt(state.anchor)}）。收盘达到 ${fmt(takeProfit)} 点（+17%）时，下一交易日将波段仓止盈减至零，保留50%核心仓。`
      : `${direction}收盘低至 ${fmt(retrace)} 点（-2.5%）或高至 ${fmt(resume)} 点（+3.0%）时，下一交易日恢复 50% 波段仓。`;
    return '<div class="analysis-grid signal-grid">'
      + finding('月末比值轮动核对', `比值 R = ${fmt(ratio, 6)}，${bounds}。${distance}${cycle}`)
      + finding('同一 ETF 内波段锚点', swing)
      + finding('500日波动率风控', rankText) + '</div>';
  }

  function renderRatio(report, model) {
    const chi = report.rows[CHI], div = report.rows[DIV];
    const ratio = chi && div ? chi.bar[1] / div.bar[1] : null;
    const confirmed = model?.day ? `${model.day} 收盘确认` : '等待两只指数收盘确认';
    $('ratioStatus').innerHTML = tile('已确认收盘比值 R', fmt(model?.ratio, 6), confirmed)
      + tile('当日实时比值 R', fmt(ratio, 6), ratio == null ? '等待同日行情'
        : `${report.day} ${report.stale || report.offline ? '最近可用报价' : report.closed ? '收盘确认' : '盘中实时参考'}`);
  }

  function renderSignal(report) {
    const model = report.model?.strategy === strategy ? report.model : null;
    renderRatio(report, model);
    const detail = $('signalDetails');
    const date = $('signalDate');
    if (report.stale || report.offline || !model || model.error) {
      date.textContent = model?.day ? `最近确认 ${model.day} 收盘` : '等待确认';
      const historical = Boolean(model?.day && model.state);
      detail.hidden = !historical;
      renderExposure(null);
      renderSignalGauges(report, historical ? model : null);
      $('marketSignal').replaceChildren(Object.assign(document.createElement('p'), {
        className: 'signal-notice', textContent: report.stale || report.offline
          ? '行情延迟或离线快照模式。以下展示最近已确认的模型状态，刷新实时行情后可核对最新调仓条件。'
          : report.model?.error || '等待确认策略指数日线。',
      }));
      if (historical) {
        const lastTarget = model.state.cap * (model.state.invested ? 1 : 0.5);
        $('marketSignal').append(Object.assign(document.createElement('p'), {
          className: 'signal-open',
          textContent: `最近确认模型方向为 ${labels[model.state.direction]}，ETF 目标总敞口 ${percent(lastTarget, lastTarget === 0.125 ? 1 : 0)}（核心仓 ${percent(model.state.cap * 0.5, 1)} + 波段仓 ${percent(model.state.invested ? model.state.cap * 0.5 : 0, 1)}）。`,
        }));
        $('signalChecks').innerHTML = `<p class="note">历史回看 · ${model.day} 收盘确认状态</p>` + triggerChecks(model);
      }
      renderRebalanceCalc();
      return;
    }
    const {plan, day, state} = model;
    const inSession = ['盘中', '午间休市'].includes(report.phase) && report.day === report.today;
    const preview = inSession && model.preview?.day === report.today ? model.preview : null;
    const applied = plan && (plan.date < report.today || (plan.date === report.today && report.phase !== '开盘前'));
    const pendingClose = report.phase === '收盘后' && day !== report.today;
    const confirmedEvents = plan ? nextEvents(plan) : [];
    const exposure = state.cap * (state.invested ? 1 : 0.5);
    const target = plan ? `${percent(exposure, exposure === 0.125 ? 1 : 0)} → ${percent(plan.target, plan.target === 0.125 ? 1 : 0)}` : '—';
    const direction = plan ? labels[plan.direction] : '等待下一交易日确认';
    const ref = plan ? `${plan.date} 开盘模型目标${applied ? ' · 已生效' : ' · 已确认'}` : '交易日历待确认';
    const watchPlan = preview?.plan;
    const previewEvents = watchPlan ? nextEvents(watchPlan) : [];
    const title = pendingClose ? '等待今日收盘日线核对确认' : inSession ? '盘中观察 · 严守收盘确认纪律'
      : confirmedEvents.join('，') || (plan ? '维持原方向和满仓/目标配置' : '等待下一交易日确认');
    const todayCheck = pendingClose ? '15:05 后自动交叉核验四路日线，确认轮动、波段和波动率风控状态。'
      : watchPlan ? `若以当前报价收盘，${watchPlan.date} 模型将${previewEvents.length ? previewEvents.join('、') : '维持原方向和目标敞口'}，标的为 ${labels[watchPlan.direction]}，目标总敞口 ${percent(watchPlan.target, watchPlan.target === 0.125 ? 1 : 0)}。`
      : inSession ? '盘中波动不触发换仓，月末仅以最后一个交易日确认收盘比值 R 判断是否轮动。'
      : '核对目标日期、ETF 代码和目标敞口，按 H_BEST 锁定规则执行。';
    const windDown = plan?.cap < 1 ? ` 风控倍率 ${percent(plan.cap, 0)}，含目标日在内剩余 ${plan.days} 个交易日。` : '';
    let openCheck = '等待目标日期确认。';
    if (applied) openCheck = '回看账户实际持仓、可用现金与模型目标是否一致。';
    else if (plan?.rotate) openCheck = `轮动执行：先卖出 ${labels[state.direction]}，再买入 ${labels[plan.direction]}（100份整手）。`;
    else if (plan?.cap < 1) openCheck = '以开盘报价复算实际 ETF 敞口；若超出目标 2.5 个百分点以上需减仓修正。';
    else if (plan?.month_start || plan?.swing || plan?.cap_changed) openCheck = '月初定投或波段/风控变化日，按最新总资产与目标敞口复核整手份额。';
    else if (plan) openCheck = '无调仓动作，耐心持有当前标的并忽略盘中噪音。';

    date.textContent = `依据 ${day} 收盘`;
    $('marketSignal').innerHTML = `<div class="signal-lead"><div><span>${preview ? '盘中实时预演 · 待收盘确认' : '日终确认模型指令'}</span>
      <strong>${title}</strong><p>${todayCheck}</p></div><div><span>${ref}</span>
      <strong>${target}</strong><p>${direction}</p></div></div>
      <p class="signal-open"><b>${applied ? '持仓核对' : '开盘执行清单'}</b> ${openCheck}${windDown}</p>`;
    $('signalChecks').innerHTML = `<p class="note">${preview ? `以下估算依据 ${preview.day} ${report.time ?? ''} 盘中实时报价推演，最终信号以收盘确认日线为准。` : `以下为 ${day} 已确认收盘状态。`}</p>`
      + triggerChecks(preview || model);
    detail.hidden = false;
    renderSignalGauges(report, preview || model);
    renderExposure(plan);
    renderRebalanceCalc();
  }

  function renderDaily(report) {
    const history = (report.trend ?? []).slice(-dailyWindowDays).reverse();
    const latest = history[0]?.[0];
    const model = report.model?.strategy === strategy ? report.model : null;
    const source = report.source === 'snapshot' ? '云端快照' : '直连日线核验';
    const checkTime = report.checked?.slice(0, 19).replace('T', ' ');
    const received = Number.isInteger(report.daily_received) ? `本次取得 ${report.daily_received}/4 路指数日线。` : '';
    const delayed = report.stale || report.offline || report.source === 'snapshot';
    let status = '等待日线';
    if (latest) {
      if (delayed) status = '最近确认日线';
      else if (latest === report.today) status = '今日收盘已确认';
      else if (report.phase === '休市') status = '休市 · 最近收盘';
      else status = '今日收盘待确认';
    }
    const badge = $('dailyBadge');
    badge.textContent = status;
    badge.dataset.state = delayed ? 'alert' : latest && latest === report.today ? 'close' : 'live';
    const modelStatus = model?.day ? `H_BEST 状态机已精确推进至 ${model.day} 收盘。` : report.model?.error || '等待日线齐全后重算模型。';
    const timeText = checkTime ? `${source} ${checkTime}（北京时间）。` : '';
    $('dailyNotice').textContent = timeText + received + modelStatus;
    $('dailyHistory').hidden = history.length === 0;
    $('dailyRows').innerHTML = history.map(([date, chi, div]) => {
      const r = chi / div;
      const zone = r < 0.325 ? '<span class="pos">低于0.325 (成长区)</span>'
        : r > 0.650 ? '<span class="neg">高于0.650 (红利区)</span>'
        : '0.325–0.650 延续走廊';
      return `<tr><th scope="row">${date}</th><td>${fmt(chi)}</td><td>${fmt(div)}</td><td><b>${fmt(r, 6)}</b></td><td>${zone}</td></tr>`;
    }).join('');

    $('dailyModel').innerHTML = '';
    if (!model?.state || !model.day) return;
    const state = model.state;
    const target = state.cap * (state.invested ? 1 : 0.5);
    const rank = model.risk[state.direction].rank;
    $('dailyModel').innerHTML = tile('模型依据日期', model.day, '已确认收盘')
      + tile('当前持仓方向', labels[state.direction], '主方案锁定标的')
      + tile('风控倍率', percent(state.cap, 0), `当前方向500日波动分位 ${percent(rank, 1)}`)
      + tile('模型目标总敞口', percent(target, target === 0.125 ? 1 : 0), state.invested ? '核心50% + 波段50%' : '核心50% (波段已止盈)')
      + tile('确认收盘比值 R', fmt(model.ratio, 6), '399006 ÷ 000922');
  }

  function render(report) {
    updateGlobalBadges(report);
    document.dispatchEvent(new CustomEvent('b21h:market-report', {detail: report}));
    renderDaily(report);
    if (!report.day || !Object.keys(report.rows || {}).length) {
      $('marketStatus').textContent = '行情暂不可用';
      $('marketStatus').dataset.state = 'alert';
      $('marketNotice').textContent = location.protocol === 'file:'
        ? '请双击“打开本地看板.cmd”或部署至 GitHub Pages 访问完整实时功能。'
        : '暂未取得实时行情，页面将自动重试。';
      $('marketReview').innerHTML = '<p class="note">等待行情后生成当日复盘。</p>';
      renderSignal(report);
      return;
    }
    renderMarket(report);
    renderReview(report);
    renderSignal(report);
  }

  async function dashboardReport() {
    let direct = null;
    if (feedMode === 'direct') {
      try {
        direct = await window.B21HLiveMarket.read();
        if (!direct.stale) return direct;
      } catch {}
    }
    try {
      const source = feedMode === 'local' ? '/api/market' : './data/cloud-market.json';
      const response = await fetch(source, {cache: 'no-store', signal: AbortSignal.timeout(7000)});
      if (!response.ok) throw new Error('行情请求失败');
      const data = await response.json();
      if (feedMode === 'local') return data;
      const snapshot = cloudFreshness(data);
      return !direct || (!snapshot.stale && !snapshot.offline) ? snapshot : direct;
    } catch (error) {
      if (direct) return direct;
      throw error;
    }
  }

  async function refresh() {
    if (loading) return;
    nextPollAt = Date.now() + pollIntervalMs;
    syncPollUI();
    if (location.protocol === 'file:') { render({rows: {}, offline: true}); return; }
    loading = true;
    for (const id of ['refreshMarket', 'globalRefreshBtn', 'recalcReportBtn']) {
      if ($(id)) $(id).disabled = true;
    }
    $('refreshMarket').textContent = '更新中…';
    try {
      lastReport = await dashboardReport();
      render(lastReport);
    } catch {
      if (lastReport) render({...lastReport, offline: true, stale: true, rows: lastReport.rows || {}});
      else render({rows: {}, offline: true, stale: true});
    } finally {
      loading = false;
      for (const id of ['refreshMarket', 'globalRefreshBtn', 'recalcReportBtn']) {
        if ($(id)) $(id).disabled = false;
      }
      $('refreshMarket').textContent = '刷新行情';
    }
  }

  // Interactive Controls Wiring
  $('refreshMarket').onclick = refresh;
  if ($('globalRefreshBtn')) $('globalRefreshBtn').onclick = refresh;
  if ($('recalcReportBtn')) $('recalcReportBtn').onclick = refresh;
  $('actualExposure').oninput = () => renderExposure(exposurePlan);

  for (const id of ['calcCash', 'calcHold510880', 'calcHold159915']) {
    $(id)?.addEventListener('input', renderRebalanceCalc);
  }
  $('syncFromLedgerBtn')?.addEventListener('click', () => {
    const h = window.B21HLedgerAPI?.getHoldings?.();
    if (h) {
      $('calcHold510880').value = h['510880'] || 0;
      $('calcHold159915').value = h['159915'] || 0;
      renderRebalanceCalc();
    }
  });
  document.addEventListener('b21h:ledger-change', () => renderRebalanceCalc());

  $('copySignalChecklist')?.addEventListener('click', async () => {
    const model = lastReport?.model;
    const st = model?.state;
    const text = st
      ? [
          `【H_BEST 操作核对单 · ${lastReport.day}】`,
          `- 模型确认基准日：${model.day}`,
          `- 当前方向标的：${labels[st.direction]}`,
          `- 已确认收盘比值 R：${fmt(model.ratio, 6)} (阈值 0.325 ~ 0.650)`,
          `- 目标总敞口：${percent(st.cap * (st.invested ? 1 : 0.5), 1)} (风控倍率 ${percent(st.cap, 0)})`,
          `- 波段锚点：${fmt(st.anchor)} (117%止盈线 ${fmt(st.anchor * 1.17)})`,
        ].join('\n')
      : '等待模型数据加载后再复制。';
    try {
      await navigator.clipboard.writeText(text);
      const btn = $('copySignalChecklist');
      const prev = btn.textContent;
      btn.textContent = '✅ 已复制核对单';
      setTimeout(() => { btn.textContent = prev; }, 1800);
    } catch {}
  });

  $('marketCategoryTabs')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-cat]');
    if (!btn) return;
    marketCategory = btn.dataset.cat;
    $('marketCategoryTabs').querySelectorAll('.seg-pill').forEach(b => b.classList.toggle('on', b === btn));
    if (lastReport) renderQuoteRows(lastReport);
  });

  $('quoteTable')?.querySelector('thead')?.addEventListener('click', e => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const key = th.dataset.sort;
    if (marketSort.key === key) marketSort.dir = marketSort.dir === 'desc' ? 'asc' : 'desc';
    else { marketSort.key = key; marketSort.dir = key === 'name' ? 'asc' : 'desc'; }
    $('quoteTable').querySelectorAll('thead th').forEach(el => {
      el.classList.remove('asc', 'desc');
      if (el === th) el.classList.add(marketSort.dir);
    });
    if (lastReport) renderQuoteRows(lastReport);
  });

  $('dailyWindowTabs')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-days]');
    if (!btn) return;
    dailyWindowDays = Number(btn.dataset.days) || 5;
    $('dailyWindowTabs').querySelectorAll('.seg-pill').forEach(b => b.classList.toggle('on', b === btn));
    if (lastReport) renderDaily(lastReport);
  });

  $('exportDailyCsvBtn')?.addEventListener('click', () => {
    const hist = lastReport?.trend || [];
    if (!hist.length) return;
    const lines = ['日期,创业板指(399006),中证红利(000922),上证指数(000001),比值R(创/红)'];
    for (const [d, c, dv, s] of hist) {
      lines.push(`${d},${c.toFixed(2)},${dv.toFixed(2)},${s.toFixed(2)},${(c / dv).toFixed(6)}`);
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `H_BEST-确认日线比值-${lastReport.day || 'export'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('trendWindowTabs')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-win]');
    if (!btn) return;
    trendWindowDays = Number(btn.dataset.win) || 20;
    $('trendWindowTabs').querySelectorAll('.seg-pill').forEach(b => b.classList.toggle('on', b === btn));
    if (lastReport) renderTrendChart(lastReport);
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden && pollEnabled) refresh(); });
  window.B21HMarketControl = { refresh, getLastReport: () => lastReport };
  refresh();
})();
