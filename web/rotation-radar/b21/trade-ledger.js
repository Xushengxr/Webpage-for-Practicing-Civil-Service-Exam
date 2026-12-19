(() => {
  const $ = id => document.getElementById(id);
  const { funds, normalize, summarize } = window.B21HTradeLedgerData;
  const storageKey = 'b21h-personal-trades-v1';
  const dateFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  function today() {
    const parts = Object.fromEntries(dateFormat.formatToParts(new Date()).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  const shares = new Intl.NumberFormat('zh-CN');
  const price = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 3, maximumFractionDigits: 6 });
  const cash = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });
  const signedCash = value => `${value > 0 ? '+' : ''}${cash.format(value)} 元`;
  const toneClass = value => value > 0 ? 'pos' : value < 0 ? 'neg' : '';

  const form = $('ledgerForm');
  const formFeedback = $('ledgerFeedback');
  const historyFeedback = $('ledgerHistoryStatus');
  const dateInput = $('ledgerDate');
  const feeInput = $('ledgerFee');
  const history = $('ledgerHistory');
  const save = $('ledgerSave');
  const openingButton = $('ledgerOpening');
  const quantityInput = $('ledgerQuantity');
  const priceInput = $('ledgerPrice');
  const marketSymbols = { '510880': 'sh510880', '159915': 'sz159915' };

  let account = summarize([]);
  let editing = null;
  let opening = false;
  let report;
  let defaultDate;
  let activeFilter = 'all';

  function feedback(element, message, isError = false) {
    element.textContent = message;
    element.hidden = !message;
    element.dataset.error = isError ? 'true' : 'false';
  }

  function parseBackup(contents) {
    const backup = JSON.parse(contents);
    if (backup?.version !== 1 || !Array.isArray(backup.trades)) {
      throw new Error('请选择从这个台账导出的 JSON 备份。');
    }
    return backup.trades.map(normalize);
  }

  function savedEntries() {
    let stored;
    try { stored = localStorage.getItem(storageKey); }
    catch { throw new Error('当前浏览器无法访问台账存储。'); }
    return stored === null ? [] : parseBackup(stored);
  }

  function changeEntries(update) {
    const commit = () => {
      const change = update(savedEntries());
      const next = summarize(change.entries);
      try {
        localStorage.setItem(storageKey, JSON.stringify({ version: 1, trades: change.entries }));
      } catch {
        throw new Error('浏览器未能保存这次更改。原有记录仍保留。');
      }
      account = next;
      renderAccount();
      document.dispatchEvent(new CustomEvent('b21h:ledger-change', { detail: account }));
      return change.count;
    };
    return navigator.locks ? navigator.locks.request(storageKey, commit) : Promise.resolve(commit());
  }

  function checkUnchanged(entries, row) {
    const saved = entries.find(item => item.id === row.id);
    if (!saved || JSON.stringify(saved) !== JSON.stringify(normalize(row))) {
      throw new Error('这笔记录已在另一个窗口变化。请核对最新记录。');
    }
  }

  function latestMark(code) {
    const quote = report?.rows?.[marketSymbols[code]];
    return Number.isFinite(quote?.bar?.[1]) ? quote.bar[1] : null;
  }

  function updateQuoteHints() {
    for (const code of ['510880', '159915']) {
      const el = $(`quoteHint${code}`);
      if (!el) continue;
      const q = report?.rows?.[marketSymbols[code]];
      if (q && Number.isFinite(q.bar?.[1])) {
        const chg = Number.isFinite(q.change) ? ` (${q.change > 0 ? '+' : ''}${(q.change * 100).toFixed(2)}%)` : '';
        el.textContent = `现价 ${q.bar[1].toFixed(3)}${chg}`;
      } else {
        el.textContent = '现价 —';
      }
    }
  }

  function updateDraftPreview() {
    const el = $('ledgerDraftPreview');
    if (!el) return;
    const qty = Number(quantityInput.value);
    const px = Number(priceInput.value);
    const fee = opening ? 0 : (Number(feeInput.value) || 0);
    if (Number.isFinite(qty) && qty > 0 && Number.isFinite(px) && px > 0) {
      const gross = qty * px;
      const side = opening ? 'buy' : form.elements.ledgerSide.value;
      const net = side === 'buy' ? gross + fee : gross - fee;
      el.textContent = `预计成交额：${cash.format(gross)} 元${fee > 0 ? ` · 含费净额：${cash.format(net)} 元` : ''}（${qty % 100 === 0 ? `${qty / 100} 手` : '非100整数倍'}）`;
    } else {
      el.textContent = '预计成交金额：输入份额与成交价后自动计算';
    }
  }

  function renderPortfolioSummary() {
    const wrap = $('ledgerPortfolioSummary');
    if (!wrap) return;
    const codes = Object.keys(funds);
    let totalCost = 0, totalValue = 0, totalRealized = 0, valuedAll = true, anyHeld = false;
    const valByCode = {};
    for (const code of codes) {
      const pos = account.positions[code];
      totalRealized += pos.realized;
      if (pos.quantity > 0) {
        anyHeld = true;
        totalCost += pos.cost;
        const mark = latestMark(code);
        if (mark !== null) {
          valByCode[code] = pos.quantity * mark;
          totalValue += valByCode[code];
        } else {
          valuedAll = false;
        }
      } else {
        valByCode[code] = 0;
      }
    }
    if (!anyHeld && account.trades.length === 0) {
      wrap.innerHTML = '';
      return;
    }
    const unrealized = anyHeld && valuedAll ? totalValue - totalCost : null;
    const unrealizedPct = unrealized !== null && totalCost > 0 ? (unrealized / totalCost * 100).toFixed(2) + '%' : '';
    const w510880 = totalValue > 0 ? Math.round((valByCode['510880'] || 0) / totalValue * 100) : 0;
    const w159915 = totalValue > 0 ? 100 - w510880 : 0;
    const kpi = (l, v, s = '', tone = '') => `<div class="kpi"><div class="l">${l}</div><div class="v ${tone}">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
    wrap.innerHTML =
      kpi('持仓参考总市值', anyHeld ? (valuedAll ? `${cash.format(totalValue)} 元` : '等待实时价') : '0.00 元', anyHeld && totalValue > 0 ? `510880 ${w510880}% · 159915 ${w159915}%` : '当前空仓') +
      kpi('在途持仓总成本', `${cash.format(totalCost)} 元`, '加权平均含已录入手续费') +
      kpi('持仓浮动盈亏', unrealized !== null ? signedCash(unrealized) : '—', unrealized !== null && unrealizedPct ? `浮动收益率 ${unrealized > 0 ? '+' : ''}${unrealizedPct}` : '待行情更新', toneClass(unrealized)) +
      kpi('累计已实现盈亏', signedCash(totalRealized), `共 ${account.trades.filter(r => r.kind !== 'opening').length} 笔历史买卖`, toneClass(totalRealized));
  }

  function renderPositions() {
    const valuationDate = $('ledgerValuationDate');
    const havePrices = Object.values(marketSymbols).some(symbol => Number.isFinite(report?.rows?.[symbol]?.bar?.[1]));
    valuationDate.textContent = havePrices ? `${report.day} ${report.offline || report.stale ? '最近报价' : '实时估值'}` : '';
    $('ledgerPositions').innerHTML = Object.entries(funds).map(([code, name]) => {
      const position = account.positions[code];
      const mark = latestMark(code);
      const held = position.quantity > 0;
      const value = held && mark !== null ? position.quantity * mark : null;
      const floatPnl = value !== null ? value - position.cost : null;
      const floatPct = floatPnl !== null && position.cost > 0 ? `${floatPnl > 0 ? '+' : ''}${(floatPnl / position.cost * 100).toFixed(2)}%` : '';
      return `<article class="ledger-position">
        <p>${name} <span>${code}</span></p>
        <strong>${shares.format(position.quantity)} <small>份</small></strong>
        <dl>
          <div><dt>每份成本</dt><dd>${held ? `${price.format(position.averageCost)} 元` : '—'}</dd></div>
          <div><dt>参考市值</dt><dd>${value === null ? '—' : `${cash.format(value)} 元`}</dd></div>
          <div><dt>浮动盈亏</dt><dd class="${toneClass(floatPnl)}">${floatPnl === null ? '—' : `${signedCash(floatPnl)} (${floatPct})`}</dd></div>
          <div><dt>已实现盈亏</dt><dd class="${toneClass(position.realized)}">${signedCash(position.realized)}</dd></div>
        </dl>
      </article>`;
    }).join('');
    renderPortfolioSummary();
  }

  function renderModel() {
    const model = report?.model;
    const hasModel = model?.strategy === 'H_best' && model.state && model.day;
    const latestPlan = hasModel && model.plan;
    const canDisplayPlan = latestPlan?.date && !report.stale && !report.offline &&
      !(report.phase === '收盘后' && model.day !== report.today) &&
      (latestPlan.date > report.today || (latestPlan.date === report.today && report.phase === '开盘前'));
    const state = canDisplayPlan ? latestPlan : hasModel ? model.state : null;
    $('ledgerModelAllocation').hidden = !state;
    $('ledgerModelMain').hidden = !state;
    $('ledgerModelEvent').hidden = true;
    if (!state) {
      $('ledgerModelDate').textContent = '等待确认的收盘信号';
      return;
    }
    const code = state.direction === 0 ? '159915' : '510880';
    const core = state.cap / 2;
    const swing = state.invested ? core : 0;
    $('ledgerModelDate').textContent = canDisplayPlan
      ? `${latestPlan.date} 开盘目标 · 依据 ${model.day} 收盘`
      : `最近确认状态 · ${model.day} 收盘`;
    $('ledgerModelMain').textContent = `${funds[code]} ${code}`;
    $('ledgerCore').textContent = percent.format(core);
    $('ledgerSwing').textContent = percent.format(swing);
    $('ledgerTarget').textContent = percent.format(core + swing);
    const events = [];
    if (canDisplayPlan) {
      if (state.rotate) events.push('月末比值触发换仓');
      if (state.swing === 1) events.push('波段止盈，目标敞口降至核心仓');
      if (state.swing === 2 || state.swing === 3) events.push('波段回补，恢复波段目标敞口');
      if (state.cap_changed) events.push(state.cap < 1 ? '风控敞口下调' : '风控期结束');
    }
    $('ledgerModelEvent').textContent = events.join('，');
    $('ledgerModelEvent').hidden = events.length === 0;
  }

  function renderAccount() {
    renderPositions();
    const transactionCount = account.trades.filter(row => row.kind !== 'opening').length;
    $('ledgerCount').textContent = `（共 ${transactionCount} 笔成交）`;
    const indexed = account.trades.map((row, index) => ({ row, index })).filter(({ row }) => {
      if (activeFilter === '510880' || activeFilter === '159915') return row.code === activeFilter;
      if (activeFilter === 'buy') return row.side === 'buy';
      if (activeFilter === 'sell') return row.side === 'sell';
      return true;
    });
    $('ledgerEmpty').hidden = indexed.length > 0;
    $('ledgerEmpty').textContent = account.trades.length === 0
      ? '还没有记录。已有 ETF 持仓可点击右上角「登记已有持仓」录入期初份额和成本。'
      : '当前筛选条件下没有匹配的成交记录。';
    $('ledgerExport').disabled = account.trades.length === 0;
    if ($('ledgerExportCsv')) $('ledgerExportCsv').disabled = account.trades.length === 0;
    history.innerHTML = indexed.map(({ row, index }) => {
      const side = row.kind === 'opening' ? '期初持仓' : row.side === 'buy' ? '买入' : '卖出';
      const value = row.kind === 'opening' ? '登记成本' : '成交额';
      const detail = row.realized == null
        ? `${value} ${cash.format(row.amount)} 元`
        : `已实现 <b class="${toneClass(row.realized)}">${signedCash(row.realized)}</b>`;
      return `<li class="ledger-record">
        <div class="ledger-record-title"><time datetime="${row.date}">${row.date}</time><strong>${funds[row.code]} ${row.code}</strong></div>
        <div class="ledger-record-fill"><b class="ledger-record-side" data-side="${row.kind || row.side}">${side}</b><span>${shares.format(row.quantity)} 份 × ${price.format(row.price)} 元</span></div>
        <div class="ledger-record-amount"><span>${detail}</span>${row.fee > 0 ? `<small>手续费 ${cash.format(row.fee)} 元</small>` : ''}</div>
        <div class="ledger-record-actions"><button class="ledger-text-btn" type="button" data-action="edit" data-row="${index}">编辑</button><button class="ledger-text-btn" type="button" data-action="remove" data-row="${index}">删除</button></div>
      </li>`;
    }).reverse().join('');
  }

  function updateForm() {
    $('ledgerFormTitle').textContent = editing ? (opening ? '修改已有持仓' : '修改成交') : opening ? '登记已有持仓' : '记一笔成交';
    $('ledgerQuantityLabel').textContent = opening ? '持仓份额' : '成交份额';
    $('ledgerPriceLabel').textContent = opening ? '平均成本（元/份）' : '成交价（元/份）';
    $('ledgerDateFieldLabel').textContent = opening ? '持仓起始日' : '成交日期';
    priceInput.placeholder = opening ? '按券商显示的平均成本' : '按券商成交价';
    $('ledgerOptionsLabel').textContent = opening ? '持仓起始日' : '日期与手续费';
    $('ledgerSideField').hidden = opening;
    $('ledgerFeeField').hidden = opening;
    openingButton.hidden = Boolean(editing);
    openingButton.setAttribute('aria-pressed', String(opening));
    openingButton.textContent = opening ? '返回记成交' : '登记已有持仓';
    $('ledgerCancel').hidden = !editing;
    save.textContent = editing ? '保存修改' : opening ? '保存持仓' : '保存成交';
    updateDraftPreview();
  }

  function updateDate() {
    dateInput.max = today();
    if (!editing && dateInput.value === defaultDate) {
      dateInput.value = defaultDate = dateInput.max;
    }
    $('ledgerDateLabel').textContent = dateInput.value;
  }

  function clearDraft() {
    editing = null;
    opening = false;
    quantityInput.value = '';
    priceInput.value = '';
    feeInput.value = '';
    dateInput.value = defaultDate = today();
    $('ledgerOptions').open = false;
    updateDate();
    updateForm();
  }

  function edit(row) {
    editing = row;
    opening = row.kind === 'opening';
    form.elements.ledgerCode.value = row.code;
    form.elements.ledgerSide.value = row.side;
    quantityInput.value = row.quantity;
    priceInput.value = row.price;
    feeInput.value = row.fee || '';
    dateInput.value = row.date;
    $('ledgerOptions').open = row.date !== today() || row.fee > 0;
    updateDate();
    updateForm();
    feedback(formFeedback, '');
    quantityInput.focus();
  }

  openingButton.onclick = () => {
    const next = !opening;
    clearDraft();
    opening = next;
    updateForm();
    feedback(formFeedback, '');
  };
  $('ledgerCancel').onclick = () => {
    clearDraft();
    feedback(formFeedback, '');
  };
  dateInput.onchange = () => {
    defaultDate = null;
    updateDate();
  };
  dateInput.onfocus = updateDate;
  quantityInput.oninput = updateDraftPreview;
  priceInput.oninput = updateDraftPreview;
  feeInput.oninput = updateDraftPreview;
  form.addEventListener('change', updateDraftPreview);

  if ($('fillLatestPriceBtn')) {
    $('fillLatestPriceBtn').onclick = () => {
      const code = form.elements.ledgerCode.value;
      const mark = latestMark(code);
      if (mark !== null) {
        priceInput.value = mark.toFixed(3);
        updateDraftPreview();
        feedback(formFeedback, `已填入 ${code} 最新参考价 ${mark.toFixed(3)} 元。`);
      } else {
        feedback(formFeedback, '暂未获取到该 ETF 最新行情价，请手动填写。', true);
      }
    };
  }

  if ($('estFeeBtn')) {
    $('estFeeBtn').onclick = () => {
      const qty = Number(quantityInput.value);
      const px = Number(priceInput.value);
      if (qty > 0 && px > 0) {
        const est = Math.max(5, +(qty * px * 0.0005).toFixed(2));
        feeInput.value = est.toFixed(2);
        updateDraftPreview();
      }
    };
  }

  document.querySelector('.lot-quick-bar')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-lot]');
    if (!btn) return;
    const lot = btn.dataset.lot;
    const code = form.elements.ledgerCode.value;
    const held = account.positions[code]?.quantity || 0;
    if (lot === 'clear') {
      quantityInput.value = '';
    } else if (lot === 'all') {
      if (held > 0) {
        if (!opening) form.elements.ledgerSide.value = 'sell';
        quantityInput.value = held;
      } else {
        feedback(formFeedback, `当前台账中 ${code} 可卖持仓为 0 份。`, true);
      }
    } else if (lot === 'half') {
      if (held >= 200) {
        if (!opening) form.elements.ledgerSide.value = 'sell';
        quantityInput.value = Math.floor(held / 200) * 100;
      } else if (held > 0) {
        quantityInput.value = Math.floor(held / 2) || held;
      } else {
        feedback(formFeedback, `当前台账中 ${code} 可卖持仓为 0 份。`, true);
      }
    } else {
      const add = Number(lot) || 0;
      const cur = Math.max(0, Math.floor(Number(quantityInput.value) || 0));
      quantityInput.value = cur + add;
    }
    updateDraftPreview();
  });

  $('ledgerFilterPills')?.addEventListener('click', e => {
    const btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    activeFilter = btn.dataset.filter;
    $('ledgerFilterPills').querySelectorAll('.seg-pill').forEach(b => b.classList.toggle('on', b === btn));
    renderAccount();
  });

  form.onsubmit = async event => {
    event.preventDefault();
    const currentEdit = editing;
    const isOpening = opening;
    save.disabled = true;
    try {
      updateDate();
      const entry = normalize({
        id: currentEdit?.id ?? (crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')),
        createdAt: currentEdit?.createdAt ?? Date.now(),
        date: dateInput.value, code: form.elements.ledgerCode.value,
        side: isOpening ? 'buy' : form.elements.ledgerSide.value,
        ...(isOpening ? { kind: 'opening' } : {}),
        quantity: quantityInput.value, price: priceInput.value, fee: isOpening ? 0 : feeInput.value,
      });
      if (entry.date > today()) throw new Error('请填写已经发生的成交日期。');
      await changeEntries(entries => {
        if (!currentEdit) return { entries: [...entries, entry] };
        checkUnchanged(entries, currentEdit);
        return { entries: entries.map(row => row.id === entry.id ? entry : row) };
      });
      clearDraft();
      feedback(formFeedback, currentEdit ? '已保存修改。' : isOpening ? '已登记已有持仓。' : '已保存成交。');
    } catch (error) {
      feedback(formFeedback, error.message, true);
    } finally {
      save.disabled = false;
    }
  };

  history.onclick = async event => {
    const button = event.target.closest('button[data-row]');
    const row = account.trades[Number(button?.dataset.row)];
    if (!row) return;
    if (button.dataset.action === 'edit') {
      edit(row);
      return;
    }
    if (!confirm(`删除 ${row.date} 的这条记录？`)) return;
    try {
      await changeEntries(entries => {
        checkUnchanged(entries, row);
        return { entries: entries.filter(item => item.id !== row.id) };
      });
      if (editing?.id === row.id) {
        clearDraft();
        feedback(formFeedback, '');
      }
      feedback(historyFeedback, '已删除记录。');
    } catch (error) {
      feedback(historyFeedback, error.message, true);
    }
  };

  $('ledgerExport').onclick = () => {
    try {
      const json = JSON.stringify({ version: 1, trades: savedEntries() }, null, 2);
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `H_BEST-成交备份-${today()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      feedback(historyFeedback, error.message, true);
    }
  };

  if ($('ledgerExportCsv')) {
    $('ledgerExportCsv').onclick = () => {
      try {
        const header = ['日期', 'ETF代码', 'ETF名称', '类型', '份额', '成交单价(元)', '手续费(元)', '成交额(元)', '已实现盈亏(元)'];
        const lines = [header.join(',')];
        for (const r of account.trades) {
          const kindLabel = r.kind === 'opening' ? '期初持仓' : r.side === 'buy' ? '买入' : '卖出';
          lines.push([
            r.date, r.code, funds[r.code], kindLabel, r.quantity,
            r.price.toFixed(4), r.fee.toFixed(2), r.amount.toFixed(2),
            r.realized == null ? '' : r.realized.toFixed(2),
          ].join(','));
        }
        const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `H_BEST-个人台账明细-${today()}.csv`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        feedback(historyFeedback, error.message, true);
      }
    };
  }

  const backupFile = $('ledgerBackupFile');
  $('ledgerImport').onclick = () => backupFile.click();
  backupFile.onchange = async () => {
    const file = backupFile.files[0];
    if (!file) return;
    try {
      const incoming = parseBackup(await file.text());
      summarize(incoming);
      const count = await changeEntries(entries => {
        const combined = new Map(entries.map(row => [row.id, row]));
        for (const row of incoming) {
          const existing = combined.get(row.id);
          if (existing && JSON.stringify(existing) !== JSON.stringify(row)) {
            throw new Error('备份中有一条记录与当前浏览器的修改冲突。当前记录已保留。');
          }
          combined.set(row.id, row);
        }
        return { entries: [...combined.values()], count: combined.size - entries.length };
      });
      feedback(historyFeedback, count ? `已导入 ${count} 条新记录。` : '备份中的记录已在台账中。');
    } catch (error) {
      feedback(historyFeedback, error instanceof SyntaxError ? '该文件无法读取为台账 JSON 备份。' : error.message, true);
    } finally {
      backupFile.value = '';
    }
  };

  function reload() {
    try {
      account = summarize(savedEntries());
      renderAccount();
    } catch (error) {
      feedback(historyFeedback, `台账读取失败。 ${error.message}`, true);
    }
  }
  window.addEventListener('storage', event => { if (event.key === storageKey || event.key === null) reload(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) updateDate(); });
  document.addEventListener('b21h:market-report', event => {
    report = event.detail;
    updateQuoteHints();
    renderModel();
    renderPositions();
  });

  window.B21HLedgerAPI = {
    getHoldings: () => ({
      '510880': account.positions['510880']?.quantity || 0,
      '159915': account.positions['159915']?.quantity || 0,
    }),
  };

  clearDraft();
  reload();
})();
