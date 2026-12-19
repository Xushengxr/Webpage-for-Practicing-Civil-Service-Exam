/* Direct, credential-free market & flash feed for the GitHub Pages edition. */
(() => {
  const SH = 'sh000001', SZ = 'sz399001', CHI = 'sz399006', DIV = 'sh000922';
  const CORE = [CHI, DIV], KEY = [SH, SZ, ...CORE];
  const EXTRA_NAMES = {
    hkHSTECH: '恒生科技',
    sz300750: '宁德时代', sz300308: '中际旭创', sz300502: '新易盛',
    sz300760: '迈瑞医疗', sz300124: '汇川技术', sz300059: '东方财富',
    sh600900: '长江电力', sh601088: '中国神华', sh601398: '工商银行',
    sh601857: '中国石油', sh601006: '大秦铁路', sh601225: '陕西煤业',
    hk00700: '腾讯控股', hk00981: '中芯国际', hk03690: '美团-W', hk01810: '小米集团-W',
  };
  const STRATEGY = 'H_best';
  const DAY = 86400000;
  const STORE = 'b21h-market-confirmed-v1';
  const clock = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const shiftDate = (day, offset) => new Date(Date.parse(day) + offset * DAY).toISOString().slice(0, 10);
  let runtime;

  function localClock(now) {
    const p = Object.fromEntries(clock.formatToParts(now).map(({type, value}) => [type, value]));
    return {day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}`};
  }

  function tradeDay(day, holidays) {
    if ([0, 6].includes(new Date(day).getUTCDay())) return false;
    const year = holidays[day.slice(0, 4)];
    return year ? !year.includes(day) : null;
  }

  function nextSession(day, holidays) {
    let following = shiftDate(day, 1);
    while (tradeDay(following, holidays) === false) following = shiftDate(following, 1);
    return tradeDay(following, holidays) ? following : null;
  }

  function phase(now, holidays) {
    if (tradeDay(now.day, holidays) === false) return '休市';
    if (now.time < '09:30:00') return '开盘前';
    if (now.time < '11:30:00' || (now.time >= '13:00:00' && now.time < '15:00:00')) return '盘中';
    return now.time < '13:00:00' ? '午间休市' : '收盘后';
  }

  async function request(path, timeoutMs = 7000) {
    const response = await fetch(path, {
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`行情请求失败 (${response.status})`);
    return response;
  }

  async function initialize() {
    const [config, seed] = await Promise.all([
      request('./data/live-market-config.json').then(r => r.json()),
      request('./data/market-seed.json').then(r => r.json()),
    ]);
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}
    return {
      config, seed,
      books: Object.fromEntries(KEY.map(s => [s, {...stored.books?.[s], ...config.books?.[s]}])),
      verified: config.verified || stored.verified === seed.date,
      turnover: {...stored.turnover, ...config.turnover},
    };
  }

  function prices(o, c, h, l) {
    const bar = [o, c, h, l].map(Number);
    if (!bar.every(x => Number.isFinite(x) && x > 0)) return null;
    const [open, close, high, low] = bar;
    const hi = Math.max(high, open, close);
    const lo = Math.min(low, open, close);
    return (hi - high) / close <= 0.002 && (low - lo) / close <= 0.002 ? [open, close, hi, lo] : null;
  }

  function parseStamp(raw) {
    const s = String(raw || '').trim();
    if (/^\d{14}$/.test(s)) {
      return {
        day: `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`,
        time: `${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}`,
      };
    }
    const m = s.match(/^(\d{4})[/-](\d{2})[/-](\d{2})\s+(\d{2}:\d{2}:\d{2})$/);
    if (m) return {day: `${m[1]}-${m[2]}-${m[3]}`, time: m[4]};
    return null;
  }

  function quote(symbol, fields, nowMs) {
    if (!fields || fields[2] !== symbol.slice(2)) return null;
    const parsed = parseStamp(fields[30]);
    if (!parsed) return null;
    const {day, time} = parsed;
    const stamp = Date.parse(`${day}T${time}+08:00`);
    if (!Number.isFinite(stamp) || stamp > nowMs + 120000) return null;
    const bar = prices(fields[5] || fields[3], fields[3], fields[33] || fields[3], fields[34] || fields[3]);
    const prev = Number(fields[4]);
    let amount = Number(fields[35]?.split('/').at(-1));
    if (!(Number.isFinite(amount) && amount > 0)) {
      const alt = Number(fields[37]);
      if (Number.isFinite(alt) && alt > 0) amount = symbol.startsWith('hk') ? alt : alt * 10000;
    }
    return bar && Number.isFinite(prev) && prev > 0
      ? {day, time, stamp, bar, prev, amount: Number.isFinite(amount) && amount > 0 ? amount : null}
      : null;
  }

  async function quotes(names, nowMs) {
    const allNames = {...names, ...EXTRA_NAMES};
    const response = await request('https://qt.gtimg.cn/q=' + Object.keys(allNames).join(','));
    const body = new TextDecoder('gb18030').decode(await response.arrayBuffer());
    const result = {};
    for (const [, symbol, fields] of body.matchAll(/v_([a-zA-Z0-9]+)="([^"]*)"/g)) {
      if (!Object.hasOwn(allNames, symbol)) continue;
      const q = quote(symbol, fields.split('~'), nowMs);
      if (q) result[symbol] = q;
    }
    if (!KEY.some(symbol => result[symbol])) throw new Error('行情源没有返回基准指数报价');
    return result;
  }

  async function daily(symbol, limit, now, nowMs, holidays) {
    const response = await request(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},day,,,${limit},qfq`);
    const {data} = await response.json();
    const row = data?.[symbol];
    const bars = {};
    for (const [day, o, c, h, l, volume] of row?.day || []) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > now.day || tradeDay(day, holidays) === false) continue;
      const bar = prices(o, c, h, l);
      if (bar) bars[day] = [...bar, Number(volume) || 0];
    }
    const q = quote(symbol, row?.qt?.[symbol], nowMs);
    const fields = row?.qt?.zhishu;
    const label = {[SH]: 'Rank_A_sh', [SZ]: 'Rank_A_sz'}[symbol];
    const splits = (fields?.slice(2, 6) || []).map(Number);
    const valid = label && q && fields?.[0] === label && fields?.[1] === label && splits.length === 4 &&
      splits.every(n => Number.isInteger(n) && n >= 0) && splits[3] > 0 &&
      splits[0] + splits[1] + splits[2] === splits[3];
    return {bars, breadth: valid ? {day: q.day, time: q.time, stamp: q.stamp, counts: splits.slice(0, 3)} : null};
  }

  async function fetchFlashes() {
    try {
      const url = 'https://newsinfo.eastmoney.com/kuaixun/v1/getlist_102_ajaxResult_12_1_.js';
      const resp = await request(url, 3800);
      const txt = await resp.text();
      const jsonStr = txt.replace(/^var\s+ajaxResult\s*=\s*/, '').trim().replace(/;$/, '');
      const data = JSON.parse(jsonStr);
      const list = data?.LivesList || [];
      return list.slice(0, 6).map(item => ({
        time: (item.showtime || '').slice(5, 16),
        title: item.title || '',
        digest: (item.digest || item.title || '').replace(/<[^>]+>/g, '').trim(),
      })).filter(x => x.digest);
    } catch {
      return [];
    }
  }

  function updateBooks(data, market, feed, now) {
    const overlap = { [CHI]: 0, [DIV]: 0 };
    let mismatch = false;
    let changed = false;
    for (const [symbol, result] of Object.entries(data)) {
      for (const [day, bar] of Object.entries(result.bars)) {
        const seedBar = market.seed.history[symbol]?.[day];
        if (seedBar) {
          overlap[symbol]++;
          mismatch ||= seedBar.some((value, i) => Math.abs(value - bar[i]) > 0.011);
        }
        const q = feed[symbol];
        if (day === now.day && (now.time < '15:05:00' || q?.day !== day || q.time < '15:00:00' ||
          q.bar.some((value, i) => Math.abs(value - bar[i]) > 0.005))) continue;
        const before = market.books[symbol][day];
        if (!before || bar.some((value, i) => value !== before[i])) {
          market.books[symbol][day] = bar;
          changed = true;
        }
      }
    }
    const verified = !mismatch && (market.verified || CORE.every(s => overlap[s] >= 3));
    changed ||= verified !== market.verified;
    market.verified = verified;
    return changed;
  }

  function sampleVolatility(returns, end) {
    const window = returns.slice(end - 20, end);
    const mean = window.reduce((sum, r) => sum + r, 0) / 20;
    return Math.sqrt(window.reduce((sum, r) => sum + (r - mean) ** 2, 0) / 19 * 244);
  }

  function risksOverTime(closes, count) {
    const returns = closes.slice(1).map((price, i) => price / closes[i] - 1);
    const vols = [];
    for (let i = Math.max(20, returns.length - count - 498); i <= returns.length; i++) {
      vols.push(sampleVolatility(returns, i));
    }
    return Array.from({length: count}, (_, day) => {
      const index = vols.length - count + day;
      const vol = vols[index] ?? null;
      const window = index >= 499 ? vols.slice(index - 499, index + 1) : [];
      const rank = window.length ? window.filter(value => value <= vol + 1e-14).length / 500 : null;
      return {vol, rank};
    });
  }

  function planOpen(state, pair, risk, date, basis) {
    const month_start = date.slice(0, 7) !== basis.slice(0, 7);
    const ratio = pair[0][1] / pair[1][1];
    const trigger = (risk[state.direction].rank ?? 0) >= 0.99;
    const days = trigger ? 45 : state.cooldown;
    const cap = days > 0 ? 0.25 : 1;
    let direction = state.direction;
    if (month_start && ratio < 0.325) direction = 0;
    if (month_start && ratio > 0.650) direction = 1;
    const rotate = direction !== state.direction;
    const swing = rotate ? 0 : state.pending;
    const invested = rotate || swing === 2 || swing === 3 || (!swing && state.invested);
    return {date, basis, direction, cap, days, trigger, invested, swing, rotate, month_start,
      target: cap * (invested ? 1 : 0.5), cap_changed: cap !== state.cap};
  }

  function advance(state, plan, pair) {
    const [open, close] = pair[plan.direction];
    const anchor = plan.rotate || plan.swing === 2 || plan.swing === 3 ? open : state.anchor;
    const sold = plan.swing === 1 ? open : plan.invested ? 0 : state.sold;
    let pending = 0;
    if (plan.invested && close >= 1.17 * anchor) pending = 1;
    if (!plan.invested && close <= 0.975 * sold) pending = 2;
    if (!plan.invested && close >= 1.03 * sold) pending = 3;
    return {direction: plan.direction, cap: plan.cap, cooldown: Math.max(0, plan.days - 1),
      anchor, sold, invested: plan.invested, pending};
  }

  function strategy(market, expected, observed, livePair) {
    const {seed, books, verified, config} = market;
    if (seed.strategy !== STRATEGY) return {error: '等待主方案状态数据。'};
    if (!verified) return {error: '等待腾讯日线与原始策略收盘价核对。'};
    const dates = [...new Set([...Object.keys(books[SH]), ...Object.keys(books[SZ])])]
      .filter(d => seed.date < d && d <= expected).sort();
    const sessions = new Set(dates);
    for (let d = shiftDate(seed.date, 1); d <= expected; d = shiftDate(d, 1)) {
      if (tradeDay(d, config.holidays) && !sessions.has(d)) return {error: `${d} 的指数收盘日线尚未齐全。`};
    }
    if (dates.some(d => KEY.some(s => !books[s][d]))) return {error: '基准与策略指数日线尚未对齐。'};
    let day = seed.date, state = seed.state;
    let pair = CORE.map(s => seed.history[s][day]);
    let last_plan = null;
    const closes = CORE.map(s => [
      ...Object.keys(seed.history[s]).sort().map(d => seed.history[s][d][1]),
      ...dates.map(d => books[s][d][1]),
    ]);
    const histories = closes.map(series => risksOverTime(series, dates.length + 1));
    dates.forEach((date, i) => {
      last_plan = planOpen(state, pair, histories.map(h => h[i]), date, day);
      pair = CORE.map(s => books[s][date]);
      state = advance(state, last_plan, pair);
      day = date;
    });
    if (day < expected) return {error: `尚未确认 ${expected} 收盘。`};
    const risk = histories.map(h => h.at(-1));
    const following = nextSession(day, config.holidays) || (observed > day ? observed : null);
    const plan = following ? planOpen(state, pair, risk, following, day) : null;
    let preview = null;
    if (livePair && plan?.date === observed && observed > day) {
      const indicative = advance(state, plan, livePair);
      const estimate = closes.map((series, i) => risksOverTime([...series, livePair[i][1]], 1)[0]);
      const afterToday = nextSession(observed, config.holidays);
      preview = {day: observed, state: indicative, risk: estimate,
        close: livePair[indicative.direction][1], ratio: livePair[0][1] / livePair[1][1],
        plan: afterToday ? planOpen(indicative, livePair, estimate, afterToday, observed) : null};
    }
    return {strategy: STRATEGY, day, seed: seed.date, state, risk, close: pair[state.direction][1],
      ratio: pair[0][1] / pair[1][1], plan, last_plan, preview};
  }

  function metrics(q, book, seedBook) {
    const combined = {...seedBook, ...book};
    const previous = Object.keys(combined).filter(day => day < q.day).sort().map(day => combined[day]);
    const [o, c, h, l] = q.bar;
    const five = previous.slice(-5);
    const recent9 = previous.slice(-9);
    const recent19 = previous.slice(-19);
    const recent59 = previous.slice(-59);
    return {
      ...q,
      change: c / q.prev - 1,
      gap: o / q.prev - 1,
      from_open: c / o - 1,
      range: (h - l) / q.prev,
      location: h > l ? (c - l) / (h - l) : null,
      five: five.length === 5 ? c / five[0][1] - 1 : null,
      twenty: recent19.length === 19 ? c / recent19[0][1] - 1 : null,
      ma5: previous.length >= 4 ? (previous.slice(-4).reduce((sum, bar) => sum + bar[1], 0) + c) / 5 : null,
      ma10: recent9.length === 9 ? (recent9.reduce((sum, bar) => sum + bar[1], 0) + c) / 10 : null,
      ma20: recent19.length === 19 ? (recent19.reduce((sum, bar) => sum + bar[1], 0) + c) / 20 : null,
      ma60: recent59.length === 59 ? (recent59.reduce((sum, bar) => sum + bar[1], 0) + c) / 60 : null,
      prior_high: five.length === 5 ? Math.max(...five.map(bar => bar[2])) : null,
      prior_low: five.length === 5 ? Math.min(...five.map(bar => bar[3])) : null,
    };
  }

  function displayRows(names, books, seedHistory, feed, day, closed) {
    const allNames = {...names, ...EXTRA_NAMES};
    const rows = {};
    for (const [symbol, name] of Object.entries(allNames)) {
      const book = books[symbol] || {};
      const seedBook = seedHistory?.[symbol] || {};
      let q = feed[symbol];
      const isHk = symbol.startsWith('hk');
      if (q && (q.day === day || isHk)) {
        if (closed && !isHk && book[day]) {
          q = {...q, bar: book[day].slice(0, 4)};
          if (q.time < '15:00:00') q = {...q, time: null, stamp: null, amount: null};
        }
      } else {
        const prior = Object.keys(book).filter(d => d < day).sort().at(-1);
        if (!prior || !book[day]) continue;
        q = {day, time: null, stamp: null, prev: book[prior][1], bar: book[day].slice(0, 4), amount: null};
      }
      rows[symbol] = {name, code: symbol.slice(2), ...metrics(q, book, seedBook)};
    }
    return rows;
  }

  function expectedClose(now, holidays, latestClose, observedToday) {
    let expected = now.time < '15:05:00' ? shiftDate(now.day, -1) : now.day;
    while (tradeDay(expected, holidays) === false) expected = shiftDate(expected, -1);
    if (tradeDay(expected, holidays) === null && latestClose < expected && !(observedToday && expected === now.day)) {
      return latestClose || expected;
    }
    return expected;
  }

  async function read() {
    const nowMs = Date.now();
    const now = localClock(nowMs);
    runtime ||= initialize().catch(error => { runtime = undefined; throw error; });
    const market = await runtime;
    const {config, seed, books, turnover} = market;
    const session = phase(now, config.holidays);
    const latest = Object.keys(books[SH]).sort().at(-1) || seed.date;
    const gap = Math.ceil((Date.parse(now.day) - Date.parse(latest)) / DAY);
    const limit = Math.min(640, Math.max(32, gap + 7));
    const [feed, dailyResults, flashes] = await Promise.all([
      quotes(config.names, nowMs),
      Promise.allSettled(KEY.map(symbol => daily(symbol, limit, now, nowMs, config.holidays))),
      fetchFlashes(),
    ]);
    const dailyData = Object.fromEntries(dailyResults.flatMap((r, i) => r.status === 'fulfilled' ? [[KEY[i], r.value]] : []));
    let changed = updateBooks(dailyData, market, feed, now);
    const confirmationLimit = now.time < '15:05:00' ? shiftDate(now.day, -1) : now.day;
    const confirmedDays = Object.keys(books[SH])
      .filter(d => d <= confirmationLimit && KEY.every(s => books[s][d])).sort();
    const latestClose = confirmedDays.at(-1) || '';
    const anchorDates = KEY.map(s => feed[s]?.day).filter(Boolean);
    const canUseToday = !['休市', '开盘前'].includes(session) && anchorDates.includes(now.day);
    const day = canUseToday ? now.day : [...anchorDates.filter(d => d < now.day), latestClose].sort().at(-1);
    if (!day) throw new Error('等待同日指数报价');
    const closed = day <= confirmationLimit && KEY.every(symbol => Boolean(books[symbol][day]));
    const rows = displayRows(config.names, books, seed.history, feed, day, closed);
    const timestamps = KEY.map(s => rows[s]?.stamp).filter(Number.isFinite);
    const oldest = timestamps.length ? Math.min(...timestamps) : null;
    const time = oldest != null ? localClock(oldest).time : null;
    const expected = expectedClose(now, config.holidays, latestClose, canUseToday);
    let stale = KEY.some(s => !rows[s]) || day < expected;
    if (session === '盘中') stale ||= day !== now.day || oldest == null || nowMs - oldest > 180000;
    if (day === now.day && session === '午间休市') stale ||= !time || time < '11:29:00';
    const breadth = {};
    for (const [symbol, {breadth: value}] of Object.entries(dailyData)) {
      if (!value || value.day !== day || oldest == null || Math.abs(value.stamp - oldest) > 180000 ||
        (closed && value.time < '15:00:00')) continue;
      breadth[symbol] = value.counts;
    }
    const trend = confirmedDays.filter(d => d <= day).slice(-20)
      .map(d => [d, books[CHI][d][1], books[DIV][d][1], books[SH][d][1]]);
    if (closed && rows[SH]?.amount > 0 && rows[SZ]?.amount > 0) {
      const total = rows[SH].amount + rows[SZ].amount;
      changed ||= turnover[day] !== total;
      turnover[day] = total;
    }
    if (changed) {
      try { localStorage.setItem(STORE, JSON.stringify({books, turnover, verified: market.verified ? seed.date : null})); }
      catch {}
    }
    const preview = !stale && !closed && canUseToday && ['盘中', '午间休市'].includes(session)
      && CORE.every(s => feed[s]?.day === now.day) ? CORE.map(s => rows[s].bar) : null;
    const previous = Object.keys(books[SH]).filter(d => d < day).sort().at(-1);
    return {
      day, time, checked: `${now.day}T${now.time}+08:00`, today: now.day, phase: session,
      closed, stale, offline: false, source: 'direct', rows, breadth, trend, flashes,
      daily_received: Object.values(dailyData).filter(data => Object.keys(data.bars).length > 0).length,
      prior_amount: turnover[previous] ?? null,
      model: strategy(market, expected, canUseToday ? day : null, preview),
    };
  }

  window.B21HLiveMarket = {read, EXTRA_NAMES};
})();
