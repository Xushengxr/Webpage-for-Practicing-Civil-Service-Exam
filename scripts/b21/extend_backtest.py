"""Extend the published H_BEST simulation with confirmed, unadjusted daily bars."""
import json
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlencode

from market import CN, CORE, READ_ERRORS, read_json, request, risks_over_time, trading_day, write_json

SYMBOLS = ("sz159915", "sh510880", "sz399006", "sh000922")
FEE, SLIP, MIN_FEE, LOT = 0.0005, 0.0002, 5, 100
INITIAL, MONTHLY = 100000, 1000


def get_bars_page(symbol, start, end, adjustment):
    query = urlencode({"param": f"{symbol},day,{start},{end},640,{adjustment}"}, safe=",")
    payload = json.loads(request("https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?" + query, timeout=12))
    data = payload["data"][symbol]
    bars = {}
    for day, op, close, high, low, *_ in data["day" if adjustment == "none" else "qfqday"]:
        values = list(map(float, (op, close, high, low)))
        if start <= day <= end and all(math.isfinite(v) and v > 0 for v in values):
            bars[day] = values
    quote = data.get("qt", {}).get(symbol, [])
    return bars, quote[30] if len(quote) > 30 else ""


def get_bars(symbol, start, end, adjustment):
    bars, quote = get_bars_page(symbol, start, end, adjustment)
    page = bars
    for _ in range(32):
        if not page or min(page) <= start:
            return bars, quote
        end = (date.fromisoformat(min(page)) - timedelta(days=1)).isoformat()
        page, _ = get_bars_page(symbol, start, end, adjustment)
        bars.update(page)
    raise ValueError(f"{symbol} 历史日线超过分页上限")


def fee_for(amount):
    return max(MIN_FEE, amount * FEE)


def step(state, day, opens, closes, signal_open, signal_close, ratio, previous_ratio,
         previous_risk, month_start, dividends):
    shares = state["shares"]
    cash = state["cash"] + sum(q * d for q, d in zip(shares, dividends))
    direction = state["direction"]
    remaining = 45 if previous_risk[direction]["rank"] >= 0.99 else state["remaining"]
    cap = 0.25 if remaining else 1.0
    remaining = max(0, remaining - 1)
    units, contributed = state["units"], state["contributed"]
    pre = cash + sum(q * p for q, p in zip(shares, opens))
    flow = MONTHLY if month_start else 0
    if flow:
        units += flow / (pre / units)
        cash += flow
        contributed += flow
    target_chi = state["target_chi"]
    invested, anchor, sold = state["invested"], state["anchor"], state["sold"]
    pending = state["pending"]
    rotate = False
    if month_start:
        new_direction = 0 if previous_ratio < 0.325 else 1 if previous_ratio > 0.650 else direction
        if new_direction != direction:
            direction = new_direction
            target_chi = 1.0 if direction == 0 else 0.0
            invested, anchor, sold, pending = True, signal_open[direction], 0.0, 0
            rotate = True
    action = 0
    if not rotate and pending:
        action = pending
        if pending == 1:
            invested, sold = False, signal_open[direction]
        else:
            invested, anchor = True, signal_open[direction]
    exposure = cap * (1.0 if invested else 0.5)
    total = cash + sum(q * p for q, p in zip(shares, opens))
    current = (total - cash) / total
    event = month_start or rotate or bool(action) or cap != state["cap"] or (cap < 1 and current > exposure + 0.025)
    trades = []
    commission = 0.0
    if event:
        desired = [math.floor(total * fraction * exposure / price / LOT) * LOT
                   for fraction, price in zip((target_chi, 1 - target_chi), opens)]
        for side in range(2):
            qty = shares[side] - desired[side]
            if qty <= 0:
                continue
            price = opens[side] * (1 - SLIP)
            fee = min(qty * price, fee_for(qty * price))
            commission += fee
            cash += qty * price - fee
            shares[side] -= qty
            trades.append([day, state["date"], ("159915", "510880")[side], "SELL", int(qty),
                           round(price, 6), round(fee, 2), 0])
        for side in range(2):
            if desired[side] <= shares[side]:
                continue
            price = opens[side] * (1 + SLIP)
            affordable = max(0, min(cash / (price * (1 + FEE)), (cash - MIN_FEE) / price))
            qty = math.floor((min(desired[side] - shares[side], affordable) + 1e-10) / LOT) * LOT
            if qty <= 0:
                continue
            fee = fee_for(qty * price)
            commission += fee
            cash -= qty * price + fee
            shares[side] += qty
            trades.append([day, state["date"], ("159915", "510880")[side], "BUY", int(qty),
                           round(price, 6), round(fee, 2), 0])
    if cash < -1e-6:
        raise ValueError("模拟现金为负")
    cash = max(0.0, cash)
    for trade in trades:
        trade[-1] = round(cash, 2)
    asset = cash + sum(q * p for q, p in zip(shares, closes))
    nav = asset / units
    close = signal_close[direction]
    pending = 1 if invested and close >= anchor * 1.17 else 0
    if not invested:
        pending = 2 if close <= sold * 0.975 else 3 if close >= sold * 1.03 else 0
    state.update(date=day, cash=cash, units=units, contributed=contributed, direction=direction,
                 target_chi=target_chi, remaining=remaining, cap=cap, invested=invested,
                 anchor=anchor, sold=sold, pending=pending, nav=nav)
    return asset, nav, flow, trades, commission


def xirr(dates, contributions, terminal):
    start = date.fromisoformat(dates[0])
    years = [(date.fromisoformat(day) - start).days / 365.25 for day in dates]
    flows = [contributions[0], *[b - a for a, b in zip(contributions, contributions[1:])]]
    def npv(rate):
        return terminal / (1 + rate) ** years[-1] - sum(
            flow / (1 + rate) ** year for flow, year in zip(flows, years) if flow)
    low, high = -0.99, 10.0
    while npv(high) > 0 and high < 1e8:
        high = high * 2 + 1
    if npv(low) < 0 or npv(high) > 0:
        raise ValueError("无法计算资金加权收益")
    for _ in range(90):
        mid = (low + high) / 2
        if npv(mid) > 0:
            low = mid
        else:
            high = mid
    return (low + high) / 2


def extend(site, now):
    data = site / "data"
    base = json.loads((data / "h-best-etf-510880-159915.json").read_text(encoding="utf-8"))
    state = json.loads((data / "backtest-checkpoint.json").read_text(encoding="utf-8"))
    seed = json.loads((data / "market-seed.json").read_text(encoding="utf-8"))
    history = json.loads((data / "calculator-history.json").read_text(encoding="utf-8"))["rows"]
    dividends = json.loads((data / "backtest-dividends.json").read_text(encoding="utf-8"))
    series, summary = base["series"], base["summary"]
    original_trade_count = len(series["trades"])
    if state["date"] != series["d"][-1] or seed["date"] != state["date"] or history[-1][0] != state["date"]:
        raise ValueError("回测基准日期不一致")
    start = state["date"]
    end = now.date().isoformat()
    if now.strftime("%H:%M") < "15:05":
        end = (now.date() - timedelta(days=1)).isoformat()
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs = [pool.submit(get_bars, symbol, start, end, "none") for symbol in SYMBOLS]
        adjusted = [pool.submit(get_bars, symbol, start, end, "qfq") for symbol in SYMBOLS[:2]]
        raw_results = [job.result() for job in jobs]
        adjusted_results = [job.result()[0] for job in adjusted]
    books = [result[0] for result in raw_results]
    original = history[-1]
    for index, bar in enumerate(books):
        expected = (original[1], original[2], original[5], original[6])[index], (original[3], original[4], original[7], original[8])[index]
        if start not in bar or any(abs(a - b) > 0.011 for a, b in zip(bar[start][:2], expected)):
            raise ValueError(f"{SYMBOLS[index]} 与回测基准价格不一致")
    if end == now.date().isoformat():
        stamp = now.strftime("%Y%m%d")
        if any(not quote.startswith(stamp) or quote[8:14] < "150000" for _, quote in raw_results):
            end = (now.date() - timedelta(days=1)).isoformat()
    sessions = sorted(day for day in books[2].keys() & books[3].keys() if start < day <= end)
    sessions_set = set(sessions)
    cursor = date.fromisoformat(start) + timedelta(days=1)
    while cursor.isoformat() <= end:
        if trading_day(cursor) is True and cursor.isoformat() not in sessions_set:
            raise ValueError(f"缺少已知交易日 {cursor} 的指数行情")
        cursor += timedelta(days=1)
    for day in sessions:
        if any(day not in book for book in books):
            raise ValueError(f"{day} 的 ETF 日线未齐全")
    previous_day = start
    for day in sessions:
        for side in range(2):
            if previous_day not in adjusted_results[side] or day not in adjusted_results[side]:
                raise ValueError(f"{day} 缺少复权对照数据")
            old_factor = adjusted_results[side][previous_day][1] / books[side][previous_day][1]
            new_factor = adjusted_results[side][day][1] / books[side][day][1]
            code = ("159915", "510880")[side]
            if abs(new_factor / old_factor - 1) > 0.005 and day not in dividends.get(code, {}):
                raise ValueError(f"{code} 在 {day} 可能发生分红或份额调整，请核对后更新分红表")
        previous_day = day
    seed_dates = sorted(seed["history"][CORE[0]])
    closes_history = [[seed["history"][symbol][day][1] for day in seed_dates] +
                      [books[index + 2][day][1] for day in sessions] for index, symbol in enumerate(CORE)]
    risks = [risks_over_time(closes, len(sessions) + 1) for closes in closes_history]
    peak, max_dd = state["peak"], state["drawdown"]
    return_sum, squares = state["return_sum"], state["return_squares"]
    annual = {str(row[0]): row for row in series["annual"]}
    for index, day in enumerate(sessions):
        prev = state["date"]
        previous_ratio = books[2][prev][1] / books[3][prev][1]
        old_nav = state["nav"]
        if day[:4] != prev[:4]:
            state.update(year_start_nav=old_nav, year_peak=old_nav, year_drawdown=0, year_contribution=0)
        opens = [book[day][0] for book in books[:2]]
        closes = [book[day][1] for book in books[:2]]
        sig_open = [book[day][0] for book in books[2:]]
        sig_close = [book[day][1] for book in books[2:]]
        ratio = sig_close[0] / sig_close[1]
        div = [dividends.get(code, {}).get(day, 0) for code in ("159915", "510880")]
        asset, nav, flow, trades, commission = step(state, day, opens, closes, sig_open, sig_close, ratio, previous_ratio,
                                                   [risk[index] for risk in risks], day[:7] != prev[:7], div)
        peak = max(peak, nav)
        max_dd = max(max_dd, 1 - nav / peak)
        daily_return = nav / old_nav - 1
        return_sum += daily_return
        squares += daily_return * daily_return
        state["year_peak"] = max(state["year_peak"], nav)
        state["year_drawdown"] = min(state["year_drawdown"], nav / state["year_peak"] - 1)
        state["year_contribution"] += flow
        annual[day[:4]] = [int(day[:4]), round(nav / state["year_start_nav"] - 1, 6),
                           round(state["year_drawdown"], 6), round(asset, 2), round(state["year_contribution"])]
        for key, value in {"d": day, "asset": round(asset, 2), "nav": round(nav, 5),
                           "dd": round(nav / peak - 1, 5), "contrib": round(state["contributed"]),
                           "exp": round(sum(q * p for q, p in zip(state["shares"], closes)) / asset, 4),
                           "tgt": round(state["cap"] * (1 if state["invested"] else 0.5), 4),
                           "dir": state["direction"], "cap": state["cap"], "ratio": round(ratio, 5)}.items():
            series[key].append(value)
        series["trades"].extend(trades)
        summary["commission"] += commission
        summary["shield_days"] += int(state["cap"] < 1)
    if sessions:
        count = len(series["d"])
        vol = math.sqrt(max(0, (squares - return_sum ** 2 / count) / max(1, count - 1)) * 244)
        series["annual"] = [annual[key] for key in sorted(annual)]
        summary.update(end=state["date"], days=count, contributed=round(state["contributed"]),
                       terminal_asset=round(asset, 2), cagr=round(nav ** (244 / count) - 1, 6),
                       max_drawdown=round(max_dd, 6), ann_vol=round(vol, 6),
                       sharpe=round((return_sum / count * 244 - 0.02) / vol, 4) if vol else 0,
                       xirr=round(xirr(series["d"], series["contrib"], asset), 6),
                       trades=len(series["trades"]), commission=round(summary["commission"], 2))
    write_json(data / "h-best-live-backtest.json", base)
    return {"end": summary["end"], "trades": summary["trades"], "added": len(series["trades"]) - original_trade_count}


def refresh(site, now, cache_dir=None):
    published = site / "data/h-best-live-backtest.json"
    cache_root = cache_dir if cache_dir is not None else site.parent / ".market-cache"
    cached = cache_root / "h-best-live-backtest.json"
    try:
        result = extend(site, now)
        write_json(cached, read_json(published, {}))
        status = {"ok": True, "checked": now.isoformat(timespec="seconds"), **result}
    except (OSError, *READ_ERRORS, ZeroDivisionError) as error:
        saved, bundled = read_json(cached, {}), read_json(published, {})
        if saved.get("summary", {}).get("end", "") > bundled.get("summary", {}).get("end", ""):
            write_json(published, saved)
        status = {"ok": False, "checked": now.isoformat(timespec="seconds"), "error": str(error)}
    write_json(site / "data/backtest-status.json", status)
    print("Backtest refresh:", status, flush=True)
    return status


if __name__ == "__main__":
    refresh(Path(__file__).resolve().parent / "site", datetime.now(CN))
