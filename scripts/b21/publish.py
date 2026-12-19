"""Refresh the public snapshot and live backtest for the static GitHub Pages site."""
from datetime import datetime
from pathlib import Path
from shutil import copyfile

from market import CN, HOLIDAYS, MARKET, READ_ERRORS, Market, write_json
from extend_backtest import refresh


def main():
    script_dir = Path(__file__).resolve().parent
    repo_root = script_dir.parent.parent
    site = repo_root / "web" / "rotation-radar" / "b21"
    runtime = script_dir / ".market-cache"
    runtime.mkdir(exist_ok=True)
    for filename in ("daily.json", "snapshot.json"):
        bootstrap = script_dir / "bootstrap" / filename
        if bootstrap.exists() and not (runtime / filename).exists():
            copyfile(bootstrap, runtime / filename)
    market = Market(site, cache_dir=runtime)
    now = datetime.now(CN)
    try:
        report = market.collect(now)
    except READ_ERRORS as error:
        print(f"Market refresh unavailable: {error}", flush=True)
        report = market.fallback(now)
    finally:
        market.executor.shutdown()
    write_json(site / "data/cloud-market.json", report)
    write_json(site / "data/live-market-config.json", {
        "names": MARKET,
        "holidays": {year: sorted(day.isoformat() for day in days) for year, days in HOLIDAYS.items()},
        "books": market.saved.get("books", {}),
        "verified": market.saved.get("verified", False),
        "turnover": market.saved.get("turnover", {}),
    })
    refresh(site, now, cache_dir=runtime)
    print(f"Cloud snapshot {report.get('day')} {report.get('time')} "
          f"phase={report.get('phase')} offline={report['offline']}", flush=True)


if __name__ == "__main__":
    main()
