"""Fetch public market data, flashes, and extend the H_best model from its ETF backtest seed."""
import json
import math
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html import unescape
from pathlib import Path
from statistics import stdev
from urllib.parse import urlencode
from urllib.request import Request, urlopen

CN = timezone(timedelta(hours=8))
ONE_DAY = timedelta(days=1)
SH, SZ, CHI, DIV = "sh000001", "sz399001", "sz399006", "sh000922"
CORE = (CHI, DIV)
KEY = (SH, SZ, *CORE)
STRATEGY = "H_best"
MARKET = {
    SH: "上证指数", SZ: "深证成指", CHI: "创业板指", DIV: "中证红利",
    "sh000300": "沪深300", "sh000688": "科创50", "sh000905": "中证500", "sh000852": "中证1000",
    "sz159915": "创业板ETF", "sh510880": "上证红利ETF",
    "sh000931": "中证可选", "sh000932": "中证消费", "sh000933": "中证医药",
    "sh000934": "中证金融地产", "sh000935": "中证信息", "sh000936": "800通信",
    "sh000928": "中证能源", "sh000930": "中证工业",
}
EXTRA_MARKET = {
    "hkHSTECH": "恒生科技",
    "sz300750": "宁德时代", "sz300308": "中际旭创", "sz300502": "新易盛",
    "sz300760": "迈瑞医疗", "sz300124": "汇川技术", "sz300059": "东方财富",
    "sh600900": "长江电力", "sh601088": "中国神华", "sh601398": "工商银行",
    "sh601857": "中国石油", "sh601006": "大秦铁路", "sh601225": "陕西煤业",
    "hk00700": "腾讯控股", "hk00981": "中芯国际", "hk03690": "美团-W", "hk01810": "小米集团-W",
}
ALL_MARKET = {**MARKET, **EXTRA_MARKET}
HOLIDAYS = {
    2026: {
        date.fromisoformat(day) for day in """
        2026-01-01 2026-01-02
        2026-02-16 2026-02-17 2026-02-18 2026-02-19 2026-02-20 2026-02-23
        2026-04-06 2026-05-01 2026-05-04 2026-05-05 2026-06-19
        2026-09-25 2026-10-01 2026-10-02 2026-10-05 2026-10-06 2026-10-07
        """.split()
    },
}
READ_ERRORS = (OSError, ValueError, TypeError, KeyError, IndexError, AttributeError)
CALENDAR_SOURCE = "https://www.sse.com.cn/disclosure/dealinstruc/closed/"
FLASH_SOURCE = "https://newsinfo.eastmoney.com/kuaixun/v1/getlist_102_ajaxResult_10_1_.js"


def trading_day(day):
    if day.weekday() >= 5:
        return False
    if day.year in HOLIDAYS:
        return day not in HOLIDAYS[day.year]
    return None


def next_session(day):
    day += ONE_DAY
    while trading_day(day) is False:
        day += ONE_DAY
    return day if trading_day(day) else None


def phase(now):
    clock = now.strftime("%H:%M")
    if trading_day(now.date()) is False:
        return "休市"
    if clock < "09:30":
        return "开盘前"
    if clock < "11:30" or "13:00" <= clock < "15:00":
        return "盘中"
    if clock < "13:00":
        return "午间休市"
    return "收盘后"


def number(value):
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("无效行情数值")
    return result


def request(url, encoding="utf-8", timeout=5):
    headers = {"User-Agent": "Mozilla/5.0", "Referer": "https://stockapp.finance.qq.com/"}
    with urlopen(Request(url, headers=headers), timeout=timeout) as response:
        return response.read(2_000_000).decode(encoding, errors="replace")


def exchange_holidays(page, year):
    text = unescape(re.sub(r"<[^>]+>", " ", page))
    text = re.sub(r"\s+", "", text)
    position = text.find(f"{year}年休市安排元旦")
    if position < 0:
        return None
    block = text[position:].split("相关公告", 1)[0]
    days = set()
    for holiday in ("元旦", "春节", "清明节", "劳动节", "端午节", "中秋节", "国庆节"):
        span = re.search(fr"{holiday}[:：](\d{{1,2}})月(\d{{1,2}})日(?:[（(][^）)]*[）)])?(?:至(\d{{1,2}})月(\d{{1,2}})日(?:[（(][^）)]*[）)])?)?休市", block)
        if not span:
            return None
        month, day, end_month, end_day = span.groups()
        start = date(year, int(month), int(day))
        end = date(year, int(end_month or month), int(end_day or day))
        if not 0 <= (end - start).days <= 15:
            return None
        days.update(start + i * ONE_DAY for i in range((end - start).days + 1))
    return days


def points(open_, close, high, low):
    o, c, h, l = map(number, (open_, close, high, low))
    if l <= 0 or c <= 0:
        raise ValueError("无效开高低收")
    hi = max(h, o, c)
    lo = min(l, o, c)
    if (hi - h) / c > 0.002 or (l - lo) / c > 0.002:
        raise ValueError("高低价偏离超限")
    return [o, c, hi, lo]


def parse_timestamp(raw):
    raw = str(raw or "").strip()
    if re.fullmatch(r"\d{14}", raw):
        return datetime.strptime(raw, "%Y%m%d%H%M%S").replace(tzinfo=CN)
    for fmt in ("%Y/%m/%d %H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(raw, fmt).replace(tzinfo=CN)
        except ValueError:
            continue
    raise ValueError("无效时间戳")


def parse_quote(symbol, fields, now):
    if fields[2] != symbol[2:]:
        raise ValueError("行情代码不匹配")
    stamp = parse_timestamp(fields[30])
    if stamp > now + timedelta(seconds=120):
        raise ValueError("行情时间晚于系统时间")
    prices = points(fields[5] or fields[3], fields[3], fields[33] or fields[3], fields[34] or fields[3])
    prev = number(fields[4])
    if prev <= 0:
        raise ValueError("无效昨收")
    amt = None
    try:
        cand = number(fields[35].rsplit("/", 1)[-1])
        if cand > 0:
            amt = cand
    except READ_ERRORS:
        pass
    if amt is None and len(fields) > 37:
        try:
            alt = number(fields[37])
            if alt > 0:
                amt = alt if symbol.startswith("hk") else alt * 10000
        except READ_ERRORS:
            pass
    return {
        "day": stamp.date().isoformat(), "time": stamp.strftime("%H:%M:%S"),
        "bar": prices, "prev": prev, "amount": amt,
    }


def quotes(now):
    text = request("https://qt.gtimg.cn/q=" + ",".join(ALL_MARKET), "gb18030")
    result = {}
    for symbol, payload in re.findall(r'v_([a-zA-Z0-9]+)="([^"]*)"', text):
        if symbol not in ALL_MARKET:
            continue
        try:
            result[symbol] = parse_quote(symbol, payload.split("~"), now)
        except READ_ERRORS:
            continue
    return result


def fetch_flashes():
    try:
        raw = request(FLASH_SOURCE, timeout=4)
        body = re.sub(r"^var\s+ajaxResult\s*=\s*", "", raw.strip()).rstrip(";")
        data = json.loads(body)
        items = []
        for row in (data.get("LivesList") or [])[:6]:
            digest = re.sub(r"<[^>]+>", "", row.get("digest") or row.get("title") or "").strip()
            if digest:
                items.append({
                    "time": (row.get("showtime") or "")[5:16],
                    "title": row.get("title") or "",
                    "digest": digest,
                })
        return items
    except READ_ERRORS:
        return []


def daily(symbol, limit, now):
    query = urlencode({"param": f"{symbol},day,,,{limit},qfq"}, safe=",")
    payload = json.loads(request("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?" + query))
    series = payload["data"][symbol]
    bars = {}
    for day, o, c, h, l, volume, *_ in series["day"]:
        if date.fromisoformat(day) > now.date() or trading_day(date.fromisoformat(day)) is False:
            continue
        try:
            bars[day] = points(o, c, h, l) + [number(volume)]
        except READ_ERRORS:
            continue
    breadth = None
    try:
        quote = parse_quote(symbol, series["qt"][symbol], now)
        fields = series["qt"]["zhishu"]
        market = {SH: "Rank_A_sh", SZ: "Rank_A_sz"}.get(symbol)
        counts = list(map(int, fields[2:6]))
        if market and fields[:2] == [market, market] and sum(counts[:3]) == counts[3] > 0:
            breadth = {"day": quote["day"], "time": quote["time"], "counts": counts[:3]}
    except READ_ERRORS:
        pass
    return bars, breadth


def read_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except READ_ERRORS:
        return default


def write_json(path, payload):
    path.parent.mkdir(exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)


def risks_over_time(closes, count):
    """Match the 20-return sample standard deviation and 500-value inclusive rank."""
    changes = [c / p - 1 for p, c in zip(closes, closes[1:])]
    first = max(20, len(changes) - count - 498)
    vols = [stdev(changes[i - 20:i]) * math.sqrt(244) for i in range(first, len(changes) + 1)]
    result = []
    for index in range(len(vols) - count, len(vols)):
        vol = vols[index] if index >= 0 else None
        window = vols[max(0, index - 499):index + 1] if index >= 0 else []
        rank = sum(v <= vol + 1e-14 for v in window) / 500 if len(window) == 500 else None
        result.append({"vol": vol, "rank": rank})
    return result


def evaluate(state, pair, risk, month_start):
    direction = state["direction"]
    ratio = pair[0][1] / pair[1][1]
    rank = risk[direction]["rank"]
    trigger = rank is not None and rank >= 0.99
    days = 45 if trigger else state["cooldown"]
    cap = 0.25 if days else 1.0
    target = direction
    if month_start:
        if ratio < 0.325:
            target = 0
        elif ratio > 0.650:
            target = 1
    swing = 0 if target != direction else state["pending"]
    invested = target != direction or swing in (2, 3) or (not swing and state["invested"])
    return {
        "direction": target, "cap": cap, "days": days, "trigger": trigger,
        "invested": invested, "swing": swing, "rotate": target != direction,
        "month_start": month_start, "target": cap * (1 if invested else 0.5),
        "cap_changed": cap != state["cap"],
    }


def advance(state, plan, pair):
    bar = pair[plan["direction"]]
    anchor = bar[0] if plan["rotate"] or plan["swing"] in (2, 3) else state["anchor"]
    sold = bar[0] if plan["swing"] == 1 else state["sold"] if not plan["invested"] else 0
    pending = 0
    if plan["invested"] and bar[1] >= 1.17 * anchor:
        pending = 1
    elif not plan["invested"]:
        if bar[1] <= 0.975 * sold:
            pending = 2
        elif bar[1] >= 1.03 * sold:
            pending = 3
    return {
        "direction": plan["direction"], "cap": plan["cap"], "cooldown": max(0, plan["days"] - 1),
        "anchor": anchor, "sold": sold, "invested": plan["invested"], "pending": pending,
    }


def model(seed, books, verified, expected, observed, live_pair=None):
    if not seed or seed.get("strategy") != STRATEGY:
        return {"error": "等待主方案状态数据。"}
    start = seed["date"]
    if not verified:
        return {"error": "等待腾讯日线与交付包价格交叉核对，暂缓计算模型信号。"}
    dates = sorted(day for day in books[SH].keys() | books[SZ].keys() if start < day <= expected)
    first, last = date.fromisoformat(start), date.fromisoformat(expected)
    for offset in range(1, (last - first).days + 1):
        day = first + offset * ONE_DAY
        if trading_day(day) and day.isoformat() not in dates:
            return {"error": f"缺少 {day} 的基准指数日线，无法确认模型状态连续。"}
    for day in dates:
        if any(day not in books[symbol] for symbol in KEY):
            return {"error": f"{day} 的沪深基准或策略指数日线尚未齐全，暂停推算。"}
    state = seed["state"]
    prices = [[bar[1] for _, bar in sorted(seed["history"][symbol].items())]
              + [books[symbol][day][1] for day in dates] for symbol in CORE]
    risks = list(zip(*(risks_over_time(closes, len(dates) + 1) for closes in prices)))
    pair = [seed["history"][symbol][start] for symbol in CORE]
    last_day = start
    latest_plan = None
    for day, risk in zip(dates, risks):
        latest_plan = evaluate(state, pair, risk, day[:7] != last_day[:7])
        latest_plan = {**latest_plan, "date": day, "basis": last_day}
        pair = [books[symbol][day] for symbol in CORE]
        state = advance(state, latest_plan, pair)
        last_day = day
    if last_day < expected:
        return {"error": f"尚未确认 {expected} 的收盘，暂停推算。"}
    risk = risks[-1]
    next_day = next_session(date.fromisoformat(last_day))
    if next_day is None and observed and observed > last_day:
        next_day = date.fromisoformat(observed)
    plan = None
    if next_day:
        plan = evaluate(state, pair, risk, next_day.isoformat()[:7] != last_day[:7])
        plan.update(date=next_day.isoformat(), basis=last_day)
    preview = None
    if live_pair and plan and observed == plan["date"] and observed > last_day:
        preview_state = advance(state, plan, live_pair)
        preview_risk = [
            risks_over_time(closes + [bar[1]], 1)[0]
            for closes, bar in zip(prices, live_pair)
        ]
        following = next_session(date.fromisoformat(observed))
        preview_plan = None
        if following:
            target_day = following.isoformat()
            preview_plan = evaluate(preview_state, live_pair, preview_risk, target_day[:7] != observed[:7])
            preview_plan.update(date=target_day, basis=observed)
        preview = {
            "day": observed, "state": preview_state, "risk": preview_risk,
            "close": live_pair[preview_state["direction"]][1], "ratio": live_pair[0][1] / live_pair[1][1],
            "plan": preview_plan,
        }
    return {
        "strategy": STRATEGY, "day": last_day, "seed": start, "state": state, "risk": risk,
        "close": pair[state["direction"]][1], "ratio": pair[0][1] / pair[1][1],
        "plan": plan, "last_plan": latest_plan, "preview": preview,
    }


def price_metrics(row, book, seed_book, day):
    combined = {**(seed_book or {}), **(book or {})}
    previous = [bar for d, bar in sorted(combined.items()) if d < day]
    o, c, h, l = row["bar"]
    p = row["prev"]
    return {
        **row, "change": c / p - 1, "gap": o / p - 1, "from_open": c / o - 1, "range": (h - l) / p,
        "location": (c - l) / (h - l) if h > l else None,
        "five": c / previous[-5][1] - 1 if len(previous) >= 5 else None,
        "twenty": c / previous[-19][1] - 1 if len(previous) >= 19 else None,
        "ma5": (sum(bar[1] for bar in previous[-4:]) + c) / 5 if len(previous) >= 4 else None,
        "ma10": (sum(bar[1] for bar in previous[-9:]) + c) / 10 if len(previous) >= 9 else None,
        "ma20": (sum(bar[1] for bar in previous[-19:]) + c) / 20 if len(previous) >= 19 else None,
        "ma60": (sum(bar[1] for bar in previous[-59:]) + c) / 60 if len(previous) >= 59 else None,
        "prior_high": max(bar[2] for bar in previous[-5:]) if len(previous) >= 5 else None,
        "prior_low": min(bar[3] for bar in previous[-5:]) if len(previous) >= 5 else None,
    }


class Market:
    def __init__(self, site, cache_dir=None):
        self.seed = read_json(site / "data/market-seed.json", None)
        self.root = cache_dir if cache_dir is not None else site.parent / ".market-cache"
        self.saved = read_json(self.root / "daily.json", {})
        for year, holidays in self.saved.get("calendar", {}).items():
            HOLIDAYS.setdefault(int(year), {date.fromisoformat(day) for day in holidays})
        self.last = read_json(self.root / "snapshot.json", None)
        self.local = self.saved.get("books", {})
        self.books = {s: self.local.get(s, {}) for s in KEY}
        self.executor = ThreadPoolExecutor(max_workers=6)
        self.daily_checked = 0
        self.daily_results = {}
        self.calendar_checked = 0

    def collect(self, now):
        today = now.date().isoformat()
        session = phase(now)
        current = now.timestamp()
        fetch_quotes = self.executor.submit(quotes, now)
        flash_job = self.executor.submit(fetch_flashes)
        calendar_job = None
        calendar_year = (now.date() + 10 * ONE_DAY).year
        if calendar_year not in HOLIDAYS and current - self.calendar_checked >= 21600:
            calendar_job = self.executor.submit(request, CALENDAR_SOURCE)
            self.calendar_checked = current
        interval = 25 if session in ("盘中", "收盘后") else 90
        if current - self.daily_checked >= interval:
            latest = max(self.books[SH], default=self.seed["date"])
            gap = (now.date() - date.fromisoformat(latest)).days
            limit = min(640, max(32, gap + 7))
            jobs = {s: self.executor.submit(daily, s, limit, now) for s in KEY}
            self.daily_results = {}
            for symbol, job in jobs.items():
                try:
                    self.daily_results[symbol] = job.result()
                except READ_ERRORS:
                    continue
            self.daily_checked = current
        try:
            live = fetch_quotes.result()
        except READ_ERRORS:
            live = {}
        try:
            flashes = flash_job.result()
        except READ_ERRORS:
            flashes = []
        if calendar_job:
            try:
                days = exchange_holidays(calendar_job.result(), calendar_year)
                if days:
                    HOLIDAYS[calendar_year] = days
                    self.saved.setdefault("calendar", {})[str(calendar_year)] = sorted(d.isoformat() for d in days)
                    write_json(self.root / "daily.json", self.saved)
                    session = phase(now)
            except READ_ERRORS:
                pass
        if not live and not self.daily_results:
            return self.fallback(now)

        changed = False
        overlap = [0, 0]
        mismatch = False
        for symbol, (bars, _) in self.daily_results.items():
            seed_bars = self.seed["history"].get(symbol, {})
            for day, bar in bars.items():
                if day in seed_bars:
                    overlap[CORE.index(symbol)] += 1
                    mismatch |= any(abs(a - b) > 0.011 for a, b in zip(bar[:4], seed_bars[day]))
                q = live.get(symbol)
                if day == today and (now.strftime("%H:%M") < "15:05" or not q or q["day"] != day
                                     or q["time"] < "15:00:00"
                                     or any(abs(a - b) > 0.005 for a, b in zip(q["bar"], bar))):
                    continue
                if self.books[symbol].get(day) != bar:
                    self.books[symbol][day] = bar
                    changed = True
        verified = False if mismatch else self.saved.get("verified", False) or min(overlap) >= 3
        if changed or verified != self.saved.get("verified"):
            self.saved.update(books=self.books, verified=verified)
            write_json(self.root / "daily.json", self.saved)

        anchor_dates = [live[s]["day"] for s in KEY if s in live]
        latest_close = max(self.books[SH].keys() & self.books[SZ].keys(), default="")
        can_use_today = session in ("盘中", "午间休市", "收盘后") and today in anchor_dates
        day = today if can_use_today else max(latest_close, max((d for d in anchor_dates if d < today), default=""))
        if not day:
            return self.fallback(now)

        confirmation_limit = today if now.strftime("%H:%M") >= "15:05" else (now.date() - ONE_DAY).isoformat()
        display_close = day <= confirmation_limit and all(day in self.books[s] for s in KEY)
        rows = {}
        seed_hist = (self.seed or {}).get("history", {})
        for symbol, name in ALL_MARKET.items():
            quote = live.get(symbol)
            book = self.books.get(symbol, {})
            is_hk = symbol.startswith("hk")
            if quote and (quote["day"] == day or is_hk):
                row = quote
                if display_close and symbol in KEY:
                    row = {**row, "bar": book[day][:4]}
            elif day in book:
                previous = max((d for d in book if d < day), default="")
                if not previous:
                    continue
                row = {"day": day, "time": None, "prev": book[previous][1], "bar": book[day][:4], "amount": None}
            else:
                continue
            rows[symbol] = {"name": name, "code": symbol[2:], **price_metrics(row, book, seed_hist.get(symbol), day)}

        session_time = min((rows[s]["time"] for s in KEY if s in rows and rows[s]["time"]), default=None)
        stale = any(s not in rows for s in KEY)
        if day == today and session == "盘中":
            stamp = datetime.fromisoformat(f"{day}T{session_time}+08:00") if session_time else None
            stale |= stamp is None or (now - stamp).total_seconds() > 180
        if day == today and session == "午间休市":
            stale |= not session_time or session_time < "11:29:00"
        expected = now.date()
        if now.strftime("%H:%M") < "15:05":
            expected -= ONE_DAY
        while trading_day(expected) is False:
            expected -= ONE_DAY
        if trading_day(expected) is None and expected.isoformat() not in self.books[SH]:
            expected = date.fromisoformat(latest_close) if latest_close else expected
        if day < expected.isoformat():
            stale = True

        breadth = {}
        for symbol, (_, value) in self.daily_results.items():
            if (value and value["day"] == day and (not display_close or value["time"] >= "15:00:00")
                    and session_time and abs(clock_seconds(value["time"]) - clock_seconds(session_time)) <= 180):
                breadth[symbol] = value["counts"]
        history_dates = sorted(set.intersection(*(set(self.books[s]) for s in KEY)))
        history = [[d, self.books[CHI][d][1], self.books[DIV][d][1], self.books[SH][d][1]]
                   for d in history_dates if d <= min(day, confirmation_limit)][-20:]
        if display_close and all(s in rows and rows[s]["amount"] for s in (SH, SZ)):
            amount = sum(rows[s]["amount"] for s in (SH, SZ))
            turnover = self.saved.setdefault("turnover", {})
            if amount != turnover.get(day):
                turnover[day] = amount
                write_json(self.root / "daily.json", self.saved)
        previous_session = max((d for d in self.books[SH] if d < day), default="")
        live_pair = None
        if not stale and not display_close and session in ("盘中", "午间休市") and day == today:
            if all(symbol in live and live[symbol]["day"] == today for symbol in CORE):
                live_pair = [rows[symbol]["bar"] for symbol in CORE]
        result = {
            "day": day, "time": session_time, "checked": now.isoformat(timespec="seconds"),
            "today": today, "phase": session, "closed": display_close, "stale": stale,
            "offline": not live, "rows": rows, "breadth": breadth, "trend": history,
            "flashes": flashes or (self.last or {}).get("flashes", []),
            "prior_amount": self.saved.get("turnover", {}).get(previous_session),
            "model": model(self.seed, self.books, verified, expected.isoformat(), day if can_use_today else None, live_pair),
        }
        if live and not stale and self.last != result and (not self.last or day >= self.last["day"]):
            self.last = result
            write_json(self.root / "snapshot.json", result)
        return result

    def fallback(self, now):
        if self.last:
            last = self.last
            rows = {symbol: row for symbol, row in last["rows"].items() if symbol in ALL_MARKET}
            last_model = last.get("model") or {}
            if last_model.get("strategy") != STRATEGY:
                trend = last.get("trend") or []
                day = trend[-1][0] if trend else self.seed["date"]
                last_model = model(self.seed, self.books, self.saved.get("verified", False), day, None)
            return {**last, "rows": rows, "model": last_model,
                    "offline": True, "stale": True, "checked": now.isoformat(timespec="seconds"),
                    "today": now.date().isoformat(), "phase": phase(now)}
        return {"offline": True, "today": now.date().isoformat(), "phase": phase(now), "rows": {}}


def clock_seconds(value):
    hour, minute, second = map(int, value.split(":"))
    return hour * 3600 + minute * 60 + second
