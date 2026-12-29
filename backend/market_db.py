import csv
import io
import math
import random
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from db import (
    fetch_spot_vix_bars_db,
    list_market_datasets_db,
    upsert_market_dataset_and_bars,
)

REGIME_PRESETS: Dict[str, Dict[str, float]] = {
    "ALL_WEATHER": {"vix_mean": 14.8, "vix_vol": 2.2, "rho": -0.68, "jump_prob": 0.025, "drift": 0.08, "vrp_scale": 0.80},
    "CALM_LOW_VIX": {"vix_mean": 11.8, "vix_vol": 1.0, "rho": -0.52, "jump_prob": 0.004, "drift": 0.09, "vrp_scale": 0.74},
    "CRASH_SPIKE": {"vix_mean": 21.5, "vix_vol": 4.0, "rho": -0.78, "jump_prob": 0.10, "drift": -0.14, "vrp_scale": 1.18},
    "TRENDING_BULL": {"vix_mean": 13.6, "vix_vol": 1.8, "rho": -0.58, "jump_prob": 0.015, "drift": 0.18, "vrp_scale": 0.85},
}

DEFAULT_DATASETS_SPEC = [
    {
        "dataset_key": "NIFTY_VIX_1Y",
        "name": "NIFTY 50 • 1Y All-Weather Spot+VIX (250d)",
        "symbol": "NIFTY",
        "sessions": 250,
        "start_spot": 23650.0,
        "regime": "ALL_WEATHER",
        "seed": 202601,
    },
    {
        "dataset_key": "BANKNIFTY_VIX_1Y",
        "name": "BANK NIFTY • 1Y Spot+VIX (250d)",
        "symbol": "BANKNIFTY",
        "sessions": 250,
        "start_spot": 50800.0,
        "regime": "ALL_WEATHER",
        "seed": 202602,
    },
    {
        "dataset_key": "NIFTY_VIX_CRASH_60D",
        "name": "NIFTY Stress • VIX Spike & Crash >28 (60d)",
        "symbol": "NIFTY",
        "sessions": 60,
        "start_spot": 25400.0,
        "regime": "CRASH_SPIKE",
        "seed": 202603,
    },
    {
        "dataset_key": "NIFTY_VIX_CALM_60D",
        "name": "NIFTY Range • Low-VIX Theta Decay <13 (60d)",
        "symbol": "NIFTY",
        "sessions": 60,
        "start_spot": 24950.0,
        "regime": "CALM_LOW_VIX",
        "seed": 202604,
    },
]

BARS_PER_SESSION = 40  # ~9.3m resolution across 09:15–15:25 IST (fast SQL + high fidelity)


def _vix_regime_tag(vix: float) -> str:
    if vix < 12.5:
        return "CALM"
    if vix < 17.5:
        return "NORMAL"
    if vix < 22.5:
        return "ELEVATED"
    return "SPIKE"


def _intraday_u_factor(bar_i: int, total_bars: int) -> float:
    frac = bar_i / max(1, total_bars - 1)
    if frac < 0.16:
        return 1.35  # 09:15 - 10:15 opening volatility
    if frac > 0.82:
        return 1.20  # 14:20 - 15:25 closing / gamma hour
    return 0.76  # midday theta chop


def generate_vix_spot_dataset(
    dataset_key: str,
    name: str,
    symbol: str = "NIFTY",
    sessions: int = 120,
    start_spot: float = 24800.0,
    vix_mean: Optional[float] = None,
    vix_vol: Optional[float] = None,
    rho: Optional[float] = None,
    regime: str = "ALL_WEATHER",
    seed: int = 202601,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    preset = REGIME_PRESETS.get(regime.upper(), REGIME_PRESETS["ALL_WEATHER"])
    theta_vix = float(vix_mean if vix_mean is not None else preset["vix_mean"])
    sig_vix = float(vix_vol if vix_vol is not None else preset["vix_vol"])
    corr = max(-0.92, min(-0.15, float(rho if rho is not None else preset["rho"])))
    jump_prob = preset["jump_prob"]
    annual_drift = preset["drift"]
    vrp_scale = preset.get("vrp_scale", 0.80)

    rng = random.Random(int(seed))
    n_sessions = max(5, min(500, int(sessions)))

    spot = max(500.0, float(start_spot))
    vix = max(8.5, min(40.0, theta_vix))
    kappa = 3.2  # VIX mean-reversion speed
    dt_day = 1.0 / 252.0
    dt_bar = dt_day / BARS_PER_SESSION
    orth_scale = math.sqrt(max(0.0, 1.0 - corr * corr))

    # Start ~n_sessions trading days back ending near Dec 2026
    cur_dt = datetime(2026, 12, 24, 9, 15, tzinfo=timezone.utc) - timedelta(days=int(n_sessions * 1.44))
    weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri"]

    bars: List[Dict[str, Any]] = []
    vix_values: List[float] = []
    bar_counter = 0

    for _ in range(n_sessions):
        while cur_dt.weekday() >= 5:
            cur_dt += timedelta(days=1)

        day_name = weekdays[cur_dt.weekday()]
        trade_date = cur_dt.strftime("%Y-%m-%d")
        # Tuesday (NIFTY) / Thursday (SENSEX/prior weekly) expiry cadence; use Tuesday for NIFTY 2026, Wed/Thu general
        dte = (1 - cur_dt.weekday()) % 7 if symbol.upper().startswith("NIFTY") else (2 - cur_dt.weekday()) % 7
        is_expiry = 1 if dte == 0 else 0

        # Overnight gap correlated inversely with VIX jump
        z_gap = rng.gauss(0.0, 1.0)
        z_vgap = corr * z_gap + orth_scale * rng.gauss(0.0, 1.0)
        is_event = rng.random() < jump_prob
        if is_event:
            shock_dir = -1.0 if rng.random() < 0.72 else 1.0
            gap_ret = shock_dir * (0.008 + rng.random() * 0.012)
            vix += max(1.2, 4.5 if shock_dir < 0 else 2.2)
        else:
            gap_ret = ((vix * vrp_scale) / 100.0) * math.sqrt(dt_day) * 0.50 * z_gap
            vix += kappa * (theta_vix - vix) * (dt_day * 0.5) + sig_vix * math.sqrt(dt_day) * z_vgap

        vix = max(8.5, min(42.0, vix))
        spot = max(500.0, spot * (1.0 + gap_ret))

        session_open_dt = cur_dt.replace(hour=3, minute=45, second=0, microsecond=0)  # 09:15 IST in UTC

        for b in range(BARS_PER_SESSION):
            u_mult = _intraday_u_factor(b, BARS_PER_SESSION)
            z_spot = rng.gauss(0.0, 1.0)
            z_vix = corr * z_spot + orth_scale * rng.gauss(0.0, 1.0)

            sigma_bar = ((vix * vrp_scale) / 100.0) * math.sqrt(dt_bar) * u_mult
            bar_open = spot
            spot_ret = annual_drift * dt_bar + sigma_bar * z_spot
            bar_close = max(500.0, bar_open * (1.0 + spot_ret))

            wick_hi = abs(rng.gauss(0.0, 0.35)) * sigma_bar * bar_open
            wick_lo = abs(rng.gauss(0.0, 0.35)) * sigma_bar * bar_open
            bar_high = max(bar_open, bar_close) + wick_hi
            bar_low = min(bar_open, bar_close) - wick_lo

            # Intraday VIX evolution + subtle expiry afternoon IV decay when calm
            dv = kappa * (theta_vix - vix) * dt_bar + sig_vix * math.sqrt(dt_bar) * math.sqrt(max(0.5, vix / 15.0)) * z_vix
            if is_expiry and b > 24 and spot_ret > -0.002:
                dv -= 0.04
            vix = max(8.5, min(44.0, vix + dv))
            vix_values.append(vix)

            bar_dt = session_open_dt + timedelta(minutes=int(b * 9.35))
            ist_dt = bar_dt + timedelta(hours=5, minutes=30)
            vol = int(max(12000, (180000 if symbol == "NIFTY" else 95000) * u_mult * (0.7 + abs(z_spot))))

            bars.append({
                "bar_idx": bar_counter,
                "ts": int(bar_dt.timestamp()),
                "trade_date": trade_date,
                "bar_time": ist_dt.strftime("%H:%M"),
                "day_of_week": day_name,
                "dte": int(dte),
                "is_expiry": is_expiry,
                "open": round(bar_open, 2),
                "high": round(bar_high, 2),
                "low": round(bar_low, 2),
                "close": round(bar_close, 2),
                "volume": vol,
                "india_vix": round(vix, 2),
                "regime": _vix_regime_tag(vix),
            })
            spot = bar_close
            bar_counter += 1

        cur_dt += timedelta(days=1)

    meta = {
        "dataset_key": dataset_key,
        "name": name,
        "symbol": symbol.upper(),
        "timeframe": "9m-intraday",
        "source_type": "SYNTHETIC_VIX_HESTON",
        "sessions": n_sessions,
        "bar_count": len(bars),
        "vix_mean": round(sum(vix_values) / max(1, len(vix_values)), 2),
        "vix_min": round(min(vix_values) if vix_values else theta_vix, 2),
        "vix_max": round(max(vix_values) if vix_values else theta_vix, 2),
        "spot_start": round(float(start_spot), 2),
        "spot_end": round(spot, 2),
        "rho": round(corr, 2),
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    return meta, bars


def parse_csv_into_dataset(
    dataset_key: str,
    name: str,
    symbol: str,
    csv_text: str,
    default_vix: float = 14.5,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    if not reader.fieldnames:
        raise ValueError("CSV header row missing.")

    bars: List[Dict[str, Any]] = []
    vix_list: List[float] = []
    weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    unique_dates = set()

    for idx, raw in enumerate(reader):
        row = {str(k).strip().lower(): str(v).strip() for k, v in raw.items() if k}
        o_str = row.get("open") or row.get("o")
        c_str = row.get("close") or row.get("c") or row.get("ltp")
        if not o_str or not c_str:
            continue
        o_px = float(o_str)
        c_px = float(c_str)
        h_px = float(row.get("high") or row.get("h") or max(o_px, c_px))
        l_px = float(row.get("low") or row.get("l") or min(o_px, c_px))
        vol = int(float(row.get("volume") or row.get("vol") or 50000))
        vix_val = float(row.get("india_vix") or row.get("vix") or default_vix)
        raw_dt = row.get("date") or row.get("datetime") or row.get("timestamp") or row.get("time") or ""

        dt_obj: Optional[datetime] = None
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d", "%d-%m-%Y %H:%M", "%d-%m-%Y"):
            try:
                dt_obj = datetime.strptime(raw_dt[:19], fmt).replace(tzinfo=timezone.utc)
                break
            except Exception:
                pass
        if dt_obj is None:
            dt_obj = datetime(2026, 1, 1, 9, 15, tzinfo=timezone.utc) + timedelta(minutes=5 * idx)

        t_date = dt_obj.strftime("%Y-%m-%d")
        unique_dates.add(t_date)
        day_nm = weekdays[dt_obj.weekday()]
        if day_nm in ("Sat", "Sun"):
            day_nm = "Mon"
        dte = (1 - dt_obj.weekday()) % 7
        vix_list.append(vix_val)

        bars.append({
            "bar_idx": idx,
            "ts": int(dt_obj.timestamp()),
            "trade_date": t_date,
            "bar_time": dt_obj.strftime("%H:%M"),
            "day_of_week": day_nm,
            "dte": int(dte),
            "is_expiry": 1 if dte == 0 else 0,
            "open": round(o_px, 2),
            "high": round(h_px, 2),
            "low": round(l_px, 2),
            "close": round(c_px, 2),
            "volume": vol,
            "india_vix": round(vix_val, 2),
            "regime": _vix_regime_tag(vix_val),
        })

    if len(bars) < 5:
        raise ValueError("CSV must contain at least 5 valid OHLC rows.")

    bars.sort(key=lambda b: b["ts"])
    for i in range(1, len(bars)):
        if bars[i]["ts"] <= bars[i - 1]["ts"]:
            bars[i]["ts"] = bars[i - 1]["ts"] + 60
        bars[i]["bar_idx"] = i

    meta = {
        "dataset_key": dataset_key,
        "name": name,
        "symbol": symbol.upper(),
        "timeframe": "csv-imported",
        "source_type": "CSV_IMPORT",
        "sessions": max(1, len(unique_dates)),
        "bar_count": len(bars),
        "vix_mean": round(sum(vix_list) / len(vix_list), 2),
        "vix_min": round(min(vix_list), 2),
        "vix_max": round(max(vix_list), 2),
        "spot_start": bars[0]["open"],
        "spot_end": bars[-1]["close"],
        "rho": -0.68,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    return meta, bars


def ensure_seeded_market_database() -> List[Dict[str, Any]]:
    existing = list_market_datasets_db()
    existing_keys = {d["dataset_key"] for d in existing}
    for spec in DEFAULT_DATASETS_SPEC:
        if spec["dataset_key"] not in existing_keys:
            meta, bars = generate_vix_spot_dataset(**spec)
            upsert_market_dataset_and_bars(meta, bars)
    return list_market_datasets_db()
