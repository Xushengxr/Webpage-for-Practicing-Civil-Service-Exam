(() => {
  const funds = Object.freeze({ '510880': '上证红利 ETF', '159915': '创业板 ETF' });
  const sides = new Set(['buy', 'sell']);

  function readPrice(value, message, allowZero = false) {
    const input = String(value ?? '').trim();
    if (allowZero && !input) return 0;
    const amount = Number(input);
    if (!/^(?:\d+(?:\.\d{1,6})?|\.\d{1,6})$/.test(input) ||
        !Number.isFinite(amount) || (!allowZero && amount <= 0)) {
      throw new Error(message);
    }
    return amount;
  }

  function normalize(entry) {
    if (!entry || typeof entry !== 'object') throw new Error('记录格式有误。');
    const { id, date, side, createdAt, kind } = entry;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(id) ||
        !Number.isSafeInteger(createdAt) || createdAt < 0) {
      throw new Error('记录编号或录入时间有误。');
    }
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-')) {
      throw new Error('请输入有效的成交日期。');
    }
    const day = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
      throw new Error('请输入有效的成交日期。');
    }

    const code = String(entry.code ?? '');
    if (!Object.hasOwn(funds, code)) throw new Error('请选择 510880 或 159915。');
    if (!sides.has(side)) throw new Error('请选择买入或卖出。');
    const input = String(entry.quantity ?? '').trim();
    const quantity = Number(input);
    if (!/^\d+$/.test(input) || !Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new Error('成交份数请输入正整数。');
    }
    const price = readPrice(entry.price, '每份价格请输入大于 0 的数字，最多保留 6 位小数。');
    const fee = readPrice(entry.fee, '费用请输入 0 或正数，最多保留 6 位小数。', true);
    if (kind !== undefined && (kind !== 'opening' || side !== 'buy' || fee !== 0)) {
      throw new Error('期初持仓请填写份数和每份成本，费用填 0。');
    }
    const record = { id, date, code, side, quantity, price, fee, createdAt };
    if (kind === 'opening') record.kind = kind;
    return record;
  }

  function summarize(entries) {
    if (!Array.isArray(entries)) throw new Error('交易记录格式有误。');
    const byDate = entries.map(normalize).sort((a, b) =>
      a.date.localeCompare(b.date) || Number(b.kind === 'opening') - Number(a.kind === 'opening') ||
      a.createdAt - b.createdAt,
    );
    const positions = Object.fromEntries(Object.keys(funds).map(code =>
      [code, { quantity: 0, cost: 0, averageCost: 0, realized: 0 }],
    ));
    const ids = new Set(), seenFunds = new Set();
    const trades = byDate.map(entry => {
      const { id, date, code, side, quantity, price, fee, kind } = entry;
      if (ids.has(id)) throw new Error('发现重复的记录编号。');
      ids.add(id);
      if (kind === 'opening' && seenFunds.has(code)) {
        throw new Error(`${funds[code]}（${code}）的期初持仓应早于该 ETF 的成交记录，且只能录入一次。`);
      }
      seenFunds.add(code);

      const position = positions[code];
      const amount = quantity * price;
      let realized = null;
      if (side === 'buy') {
        position.quantity += quantity;
        position.cost += amount + fee;
      } else {
        if (quantity > position.quantity) {
          throw new Error(`${date} 的 ${code} 卖出 ${quantity} 份，当时可用持仓为 ${position.quantity} 份。请核对成交日期或补录此前的持仓。`);
        }
        const remaining = position.quantity - quantity;
        const soldCost = remaining === 0 ? position.cost : (position.cost / position.quantity) * quantity;
        realized = amount - fee - soldCost;
        position.realized += realized;
        position.quantity = remaining;
        position.cost = remaining === 0 ? 0 : position.cost - soldCost;
      }
      if (!Number.isSafeInteger(position.quantity) ||
          ![amount, position.cost, position.realized].every(Number.isFinite)) {
        throw new Error('份数或金额超出可记录范围。');
      }
      position.averageCost = position.quantity > 0 ? position.cost / position.quantity : 0;
      return { ...entry, amount, realized };
    });
    return { trades, positions };
  }

  window.B21HTradeLedgerData = Object.freeze({ funds, normalize, summarize });
})();
