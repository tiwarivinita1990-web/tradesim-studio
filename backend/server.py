import asyncio
import json
import math
import random
import time
import uuid
from typing import Any, Dict, List, Optional
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from brokers import exchange_zerodha_request_token, place_live_broker_order, verify_broker_connection
from db import (
    add_feedback_db,
    delete_market_dataset_db,
    delete_strategy_db,
    fetch_recent_orders,
    fetch_spot_vix_bars_db,
    get_database_stats_db,
    init_db,
    list_backtest_runs_db,
    list_feedback_db,
    list_market_datasets_db,
    list_strategies_db,
    load_risk_state,
    log_backtest_run,
    log_order,
    save_risk_state,
    upsert_market_dataset_and_bars,
    upsert_strategy,
    upvote_feedback_db,
)
from market_db import ensure_seeded_market_database, generate_vix_spot_dataset, parse_csv_into_dataset
from vault import clear_credentials, get_masked_credentials, load_credentials, save_credentials

app = FastAPI(title="TradeSim Trade Socket Bridge", version="1.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_pna_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


class BrokerSaveRequest(BaseModel):
    broker: str = "SANDBOX"
    client_id: str = ""
    api_key: str = ""
    api_secret: str = ""
    access_token: str = ""
    static_ip_note: str = ""
    verify_live: bool = False


class KiteExchangeRequest(BaseModel):
    request_token: str


class ArmRequest(BaseModel):
    armed: bool


class RiskConfigRequest(BaseModel):
    daily_max_loss: float = 5000.0
    daily_profit_lock: float = 10000.0
    unlock_kill_switch: bool = False


class OrderRequest(BaseModel):
    symbol: str
    side: str  # BUY or SELL
    qty: int
    order_type: str = "MARKET"
    price: float = 0.0
    sl_points: float = 0.0
    tp_points: float = 0.0
    exchange: str = "NFO"
    product: str = "NRML"
    security_id: str = ""


class BasketOrderRequest(BaseModel):
    orders: List[OrderRequest]


class AlgoLegConfig(BaseModel):
    side: str = "SELL"
    type: str = "CE"
    strike_mode: str = "ATM"  # ATM | PREMIUM | DELTA | ATM_PCT | STRADDLE_WIDTH
    strike_offset: int = 0
    pct_offset: float = 0.0
    straddle_mult: float = 0.0
    wait_trade_pct: float = 0.0
    target_premium: float = 110.0
    target_delta: float = 0.30
    lots: int = 1
    sl_pct: float = 25.0
    tp_pct: float = 60.0
    trail_pct: float = 15.0
    reentry_max: int = 0


class AlgoDeployRequest(BaseModel):
    name: str
    underlying: str = "NIFTY"
    spot: float = 25500.0
    dte: int = 5
    entry_time: str = "09:20"
    exit_time: str = "15:15"
    sl_to_cost_other_leg: bool = True
    sq_off_mode: str = "ONE_LEG"  # ONE_LEG | ALL_LEGS
    overall_sl: float = 4000.0
    overall_tp: float = 8000.0
    lock_profit_trigger: float = 0.0
    lock_profit_min: float = 0.0
    mode: str = "PAPER"  # PAPER | LIVE
    auto_execute_now: bool = True
    legs: List[AlgoLegConfig]


class BacktestSaveRequest(BaseModel):
    strategy_name: str
    underlying: str
    sessions: int
    net_pnl: float
    win_rate: float
    max_dd: float
    summary_json: str = "{}"


class TradingViewWebhookRequest(BaseModel):
    secret: str = "TRADESIM-LOCAL-WEBHOOK"
    symbol: str
    action: str  # BUY | SELL | EXIT
    qty: int = 65
    sl_points: float = 0.0
    tp_points: float = 0.0
    tag: str = "TradingView"


class MarketDbGenerateRequest(BaseModel):
    dataset_key: str
    name: str
    symbol: str = "NIFTY"
    sessions: int = 90
    start_spot: float = 25000.0
    vix_mean: float = 15.0
    vix_vol: float = 2.6
    rho: float = -0.68
    regime: str = "ALL_WEATHER"
    seed: int = 202699


class MarketDbCsvImportRequest(BaseModel):
    dataset_key: str
    name: str
    symbol: str = "NIFTY"
    csv_text: str
    default_vix: float = 14.5


INDEX_SPECS = {
    "NIFTY": {"lot": 65, "step": 50, "iv": 0.145},
    "BANKNIFTY": {"lot": 30, "step": 100, "iv": 0.165},
    "FINNIFTY": {"lot": 60, "step": 50, "iv": 0.15},
    "SENSEX_DEC": {"lot": 20, "step": 100, "iv": 0.14},
    "SENSEX_JAN27": {"lot": 25, "step": 100, "iv": 0.14},
    "MIDCPNIFTY": {"lot": 120, "step": 25, "iv": 0.175},
}


def _norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _bs_price_delta(spot: float, strike: float, dte: int, iv: float, opt_type: str) -> Dict[str, float]:
    t = max(1, dte) / 365.0
    r = 0.07
    sqrt_t = math.sqrt(t)
    d1 = (math.log(max(1.0, spot) / max(1.0, strike)) + (r + 0.5 * iv * iv) * t) / (iv * sqrt_t)
    d2 = d1 - iv * sqrt_t
    if opt_type.upper() == "CE":
        px = spot * _norm_cdf(d1) - strike * math.exp(-r * t) * _norm_cdf(d2)
        delta = _norm_cdf(d1)
    else:
        px = strike * math.exp(-r * t) * _norm_cdf(-d2) - spot * _norm_cdf(-d1)
        delta = _norm_cdf(d1) - 1.0
    return {"price": max(2.0, round(px, 2)), "delta": round(abs(delta), 3)}


class TradeEngineState:
    def __init__(self) -> None:
        self.live_armed: bool = False
        self.daily_max_loss: float = 5000.0
        self.daily_profit_lock: float = 10000.0
        self.kill_switch_triggered: bool = False
        self.kill_reason: str = ""
        self.realized_pnl: float = 0.0
        self.ticks: Dict[str, Dict[str, Any]] = {
            "NIFTY 25500 CE": {"symbol": "NIFTY 25500 CE", "ltp": 142.50, "open": 138.00, "bid": 142.35, "ask": 142.65, "vol": 420500},
            "NIFTY 25500 PE": {"symbol": "NIFTY 25500 PE", "ltp": 128.40, "open": 134.00, "bid": 128.25, "ask": 128.55, "vol": 398100},
            "NIFTY FUT": {"symbol": "NIFTY FUT", "ltp": 25532.00, "open": 25490.00, "bid": 25531.50, "ask": 25532.50, "vol": 182400},
            "BANKNIFTY 54200 CE": {"symbol": "BANKNIFTY 54200 CE", "ltp": 318.20, "open": 305.00, "bid": 317.90, "ask": 318.50, "vol": 215000},
            "BANKNIFTY 54200 PE": {"symbol": "BANKNIFTY 54200 PE", "ltp": 294.60, "open": 310.00, "bid": 294.30, "ask": 294.90, "vol": 198400},
        }
        self.positions: Dict[str, Dict[str, Any]] = {}
        self.orders: List[Dict[str, Any]] = []
        self.algo_strategies: Dict[str, Dict[str, Any]] = {}
        self.order_seq: int = 1000
        self.clients: List[WebSocket] = []

    def next_order_id(self, prefix: str = "SIM") -> str:
        self.order_seq += 1
        return f"{prefix}-{self.order_seq}"

    def compute_mtm(self) -> float:
        mtm = 0.0
        for sym, pos in self.positions.items():
            ltp = self.ticks.get(sym, {}).get("ltp", pos["avg_price"])
            if pos["side"] == "BUY":
                mtm += (ltp - pos["avg_price"]) * pos["qty"]
            else:
                mtm += (pos["avg_price"] - ltp) * pos["qty"]
        return round(mtm, 2)

    def resolve_option_leg(self, underlying: str, spot: float, dte: int, leg: AlgoLegConfig) -> Dict[str, Any]:
        spec = INDEX_SPECS.get(underlying.upper(), INDEX_SPECS["NIFTY"])
        step = spec["step"]
        iv = spec["iv"]
        atm = round(spot / step) * step
        chosen_strike = atm

        mode = leg.strike_mode.upper()
        if mode == "PREMIUM":
            best_diff = 1e9
            for k_idx in range(-20, 21):
                k = atm + k_idx * step
                est = _bs_price_delta(spot, k, dte, iv, leg.type)["price"]
                diff = abs(est - max(5.0, float(leg.target_premium)))
                if diff < best_diff:
                    best_diff = diff
                    chosen_strike = k
        elif mode == "DELTA":
            best_diff = 1e9
            for k_idx in range(-20, 21):
                k = atm + k_idx * step
                est_d = _bs_price_delta(spot, k, dte, iv, leg.type)["delta"]
                diff = abs(est_d - min(0.95, max(0.05, float(leg.target_delta))))
                if diff < best_diff:
                    best_diff = diff
                    chosen_strike = k
        elif mode == "ATM_PCT":
            raw_target = spot * (1.0 + float(leg.pct_offset or 0.0) / 100.0)
            chosen_strike = round(raw_target / step) * step
        elif mode == "STRADDLE_WIDTH":
            ce_atm = _bs_price_delta(spot, atm, dte, iv, "CE")["price"]
            pe_atm = _bs_price_delta(spot, atm, dte, iv, "PE")["price"]
            sw = ce_atm + pe_atm
            raw_target = atm + float(leg.straddle_mult or 0.0) * sw
            chosen_strike = round(raw_target / step) * step
        else:
            chosen_strike = atm + int(leg.strike_offset)

        bs = _bs_price_delta(spot, chosen_strike, dte, iv, leg.type)
        sym = f"{underlying.upper()} {int(chosen_strike)} {leg.type.upper()}"
        if sym not in self.ticks:
            px = bs["price"]
            spread = max(0.05, round(px * 0.001, 2))
            self.ticks[sym] = {
                "symbol": sym,
                "ltp": px,
                "open": px,
                "bid": round(px - spread, 2),
                "ask": round(px + spread, 2),
                "vol": random.randint(45000, 180000),
                "change_pct": 0.0,
            }
        return {"symbol": sym, "strike": int(chosen_strike), "ltp": self.ticks[sym]["ltp"], "lot_size": spec["lot"]}

    async def deploy_algo_strategy(self, req: AlgoDeployRequest) -> Dict[str, Any]:
        sid = f"ALG-{uuid.uuid4().hex[:6].upper()}"
        creds = load_credentials()
        broker = creds.get("broker", "SANDBOX").upper()
        exec_live = req.mode.upper() == "LIVE" and self.live_armed and broker != "SANDBOX"

        resolved_legs = []
        for idx, leg in enumerate(req.legs):
            res = self.resolve_option_leg(req.underlying, req.spot, req.dte, leg)
            qty = max(1, int(leg.lots)) * res["lot_size"]
            resolved_legs.append({"leg": leg.model_dump(), **res, "qty": qty, "leg_idx": idx})

        strat_rec = {
            "id": sid,
            "name": req.name.strip() or f"{req.underlying} Options Algo",
            "underlying": req.underlying.upper(),
            "mode": "LIVE" if exec_live else "PAPER",
            "status": "RUNNING",
            "entry_time": req.entry_time,
            "exit_time": req.exit_time,
            "sl_to_cost_other_leg": bool(req.sl_to_cost_other_leg),
            "sq_off_mode": req.sq_off_mode.upper(),
            "overall_sl": float(req.overall_sl),
            "overall_tp": float(req.overall_tp),
            "lock_profit_trigger": float(req.lock_profit_trigger),
            "lock_profit_min": float(req.lock_profit_min),
            "profit_locked": False,
            "trigger_count": 0,
            "realized_pnl": 0.0,
            "live_mtm": 0.0,
            "legs": resolved_legs,
            "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        self.algo_strategies[sid] = strat_rec

        if req.auto_execute_now and not self.kill_switch_triggered:
            for item in resolved_legs:
                leg_cfg = item["leg"]
                side = leg_cfg["side"].upper()
                sym = item["symbol"]
                ltp = self.ticks[sym]["ltp"]
                sl_pts = round(ltp * (float(leg_cfg.get("sl_pct", 0)) / 100.0), 2) if leg_cfg.get("sl_pct", 0) > 0 else 0.0
                tp_pts = round(ltp * (float(leg_cfg.get("tp_pct", 0)) / 100.0), 2) if leg_cfg.get("tp_pct", 0) > 0 else 0.0
                o_req = OrderRequest(symbol=sym, side=side, qty=item["qty"], order_type="MARKET", sl_points=sl_pts, tp_points=tp_pts)
                order_id = self.next_order_id("ALG")
                mode_label = f"ALGO-PAPER ({req.name[:14]})"
                if exec_live:
                    live_res = await place_live_broker_order(creds, o_req.model_dump())
                    if live_res.get("ok"):
                        order_id = live_res["broker_order_id"]
                        mode_label = f"{broker} ALGO-LIVE"
                self.execute_sim_fill(
                    o_req,
                    ltp,
                    order_id,
                    mode_label,
                    extra={
                        "strategy_id": sid,
                        "trail_pct": float(leg_cfg.get("trail_pct", 0)),
                        "reentry_rem": int(leg_cfg.get("reentry_max", 0)),
                        "sl_pct": float(leg_cfg.get("sl_pct", 0)),
                    },
                )
            strat_rec["trigger_count"] += 1

        upsert_strategy({
            "id": sid,
            "name": strat_rec["name"],
            "underlying": strat_rec["underlying"],
            "mode": strat_rec["mode"],
            "status": strat_rec["status"],
            "config_json": json.dumps(strat_rec),
            "trigger_count": strat_rec["trigger_count"],
            "realized_pnl": strat_rec["realized_pnl"],
            "created_at": strat_rec["created_at"],
        })
        return strat_rec

    def snapshot(self) -> Dict[str, Any]:
        mtm = self.compute_mtm()
        pos_list = []
        strat_mtm_map: Dict[str, float] = {}
        for sym, pos in self.positions.items():
            ltp = self.ticks.get(sym, {}).get("ltp", pos["avg_price"])
            pos_mtm = ((ltp - pos["avg_price"]) if pos["side"] == "BUY" else (pos["avg_price"] - ltp)) * pos["qty"]
            sid = pos.get("strategy_id")
            if sid:
                strat_mtm_map[sid] = strat_mtm_map.get(sid, 0.0) + pos_mtm
            pos_list.append({
                **pos,
                "ltp": round(ltp, 2),
                "mtm": round(pos_mtm, 2),
            })

        strat_list = []
        for sid, s in self.algo_strategies.items():
            live_m = round(strat_mtm_map.get(sid, 0.0), 2)
            s["live_mtm"] = live_m
            strat_list.append({
                "id": s["id"],
                "name": s["name"],
                "underlying": s["underlying"],
                "mode": s["mode"],
                "status": s["status"],
                "entry_time": s["entry_time"],
                "exit_time": s["exit_time"],
                "sl_to_cost_other_leg": s["sl_to_cost_other_leg"],
                "overall_sl": s["overall_sl"],
                "overall_tp": s["overall_tp"],
                "trigger_count": s["trigger_count"],
                "realized_pnl": round(s.get("realized_pnl", 0.0), 2),
                "live_mtm": live_m,
                "legs_count": len(s.get("legs", [])),
                "created_at": s["created_at"],
            })

        return {
            "broker": load_credentials().get("broker", "SANDBOX"),
            "live_armed": self.live_armed,
            "kill_switch_triggered": self.kill_switch_triggered,
            "kill_reason": self.kill_reason,
            "daily_max_loss": self.daily_max_loss,
            "daily_profit_lock": self.daily_profit_lock,
            "realized_pnl": round(self.realized_pnl, 2),
            "unrealized_mtm": mtm,
            "total_pnl": round(self.realized_pnl + mtm, 2),
            "positions": pos_list,
            "orders": self.orders[:40],
            "algo_strategies": strat_list,
        }

    def execute_sim_fill(
        self,
        order: OrderRequest,
        exec_price: float,
        broker_id: str,
        mode_label: str,
        extra: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        sym = order.symbol
        side = order.side.upper()
        qty = int(order.qty)
        extra = extra or {}

        existing = self.positions.get(sym)
        if existing and existing["side"] != side:
            close_qty = min(qty, existing["qty"])
            pnl = ((exec_price - existing["avg_price"]) if existing["side"] == "BUY" else (existing["avg_price"] - exec_price)) * close_qty
            self.realized_pnl += pnl
            sid = existing.get("strategy_id")
            if sid and sid in self.algo_strategies:
                self.algo_strategies[sid]["realized_pnl"] = round(self.algo_strategies[sid].get("realized_pnl", 0.0) + pnl, 2)
            existing["qty"] -= close_qty
            rem = qty - close_qty
            if existing["qty"] <= 0:
                del self.positions[sym]
            if rem > 0:
                self.positions[sym] = {
                    "symbol": sym,
                    "side": side,
                    "qty": rem,
                    "avg_price": round(exec_price, 2),
                    "best_fav": round(exec_price, 2),
                    "sl_price": round((exec_price - order.sl_points) if side == "BUY" else (exec_price + order.sl_points), 2) if order.sl_points > 0 else None,
                    "tp_price": round((exec_price + order.tp_points) if side == "BUY" else (exec_price - order.tp_points), 2) if order.tp_points > 0 else None,
                    **extra,
                }
        elif existing and existing["side"] == side:
            total_qty = existing["qty"] + qty
            avg = ((existing["avg_price"] * existing["qty"]) + (exec_price * qty)) / total_qty
            existing["qty"] = total_qty
            existing["avg_price"] = round(avg, 2)
        else:
            self.positions[sym] = {
                "symbol": sym,
                "side": side,
                "qty": qty,
                "avg_price": round(exec_price, 2),
                "best_fav": round(exec_price, 2),
                "sl_price": round((exec_price - order.sl_points) if side == "BUY" else (exec_price + order.sl_points), 2) if order.sl_points > 0 else None,
                "tp_price": round((exec_price + order.tp_points) if side == "BUY" else (exec_price - order.tp_points), 2) if order.tp_points > 0 else None,
                **extra,
            }

        rec = {
            "order_id": broker_id,
            "symbol": sym,
            "side": side,
            "qty": qty,
            "price": round(exec_price, 2),
            "mode": mode_label,
            "status": "FILLED",
            "time": time.strftime("%H:%M:%S"),
        }
        self.orders.insert(0, rec)
        log_order(rec)
        save_risk_state(self.daily_max_loss, self.daily_profit_lock, self.realized_pnl, self.kill_switch_triggered, self.kill_reason)
        return rec

    async def square_off_strategy(self, strategy_id: str, reason: str = "Strategy Square-Off") -> List[Dict[str, Any]]:
        closed = []
        creds = load_credentials()
        broker = creds.get("broker", "SANDBOX").upper()
        for sym in list(self.positions.keys()):
            pos = self.positions[sym]
            if pos.get("strategy_id") != strategy_id:
                continue
            exit_side = "SELL" if pos["side"] == "BUY" else "BUY"
            ltp = self.ticks.get(sym, {}).get("ltp", pos["avg_price"])
            req = OrderRequest(symbol=sym, side=exit_side, qty=pos["qty"], order_type="MARKET")
            order_id = self.next_order_id("ALGEX")
            mode_label = f"ALGO-EXIT ({reason})"
            if self.live_armed and broker != "SANDBOX":
                res = await place_live_broker_order(creds, req.model_dump())
                if res.get("ok"):
                    order_id = res["broker_order_id"]
                    mode_label = f"{broker} ({reason})"
            rec = self.execute_sim_fill(req, ltp, order_id, mode_label)
            closed.append(rec)
        if strategy_id in self.algo_strategies:
            s = self.algo_strategies[strategy_id]
            s["status"] = "SQUARED_OFF"
            upsert_strategy({
                "id": s["id"],
                "name": s["name"],
                "underlying": s["underlying"],
                "mode": s["mode"],
                "status": s["status"],
                "config_json": json.dumps(s),
                "trigger_count": s["trigger_count"],
                "realized_pnl": s.get("realized_pnl", 0.0),
                "created_at": s["created_at"],
            })
        return closed

    async def square_off_all(self, reason: str = "Manual Square-Off") -> List[Dict[str, Any]]:
        closed = []
        creds = load_credentials()
        broker = creds.get("broker", "SANDBOX").upper()
        for sym in list(self.positions.keys()):
            pos = self.positions[sym]
            exit_side = "SELL" if pos["side"] == "BUY" else "BUY"
            ltp = self.ticks.get(sym, {}).get("ltp", pos["avg_price"])
            req = OrderRequest(symbol=sym, side=exit_side, qty=pos["qty"], order_type="MARKET")
            order_id = self.next_order_id("EXIT")
            mode_label = "SANDBOX"
            if self.live_armed and broker != "SANDBOX":
                res = await place_live_broker_order(creds, req.model_dump())
                order_id = res.get("broker_order_id", order_id)
                mode_label = broker if res.get("ok") else f"{broker}-ERR"
            rec = self.execute_sim_fill(req, ltp, order_id, f"{mode_label} ({reason})")
            closed.append(rec)
        return closed

    async def step_market_ticks(self) -> None:
        # Advance simulated ticks cleanly and enforce Trailing SL, SL-to-Cost, Re-entry & MTM Kill-Switch
        for sym, t in self.ticks.items():
            step = max(0.05, t["ltp"] * 0.0022)
            delta = (random.random() - 0.495) * step
            new_ltp = max(1.0, round(t["ltp"] + delta, 2))
            spread = max(0.05, round(new_ltp * 0.0008, 2))
            t["ltp"] = new_ltp
            t["bid"] = round(new_ltp - spread, 2)
            t["ask"] = round(new_ltp + spread, 2)
            t["vol"] += random.randint(250, 2200)
            t["change_pct"] = round(((new_ltp - t["open"]) / t["open"]) * 100, 2)

        for sym in list(self.positions.keys()):
            pos = self.positions.get(sym)
            if not pos:
                continue
            ltp = self.ticks.get(sym, {}).get("ltp", pos["avg_price"])

            # Dynamic Trailing Stop-Loss ratchet
            trail_pct = float(pos.get("trail_pct") or 0)
            if trail_pct > 0:
                if pos["side"] == "BUY" and ltp > pos.get("best_fav", pos["avg_price"]):
                    pos["best_fav"] = ltp
                    trailed = round(ltp * (1 - trail_pct / 100.0), 2)
                    if not pos.get("sl_price") or trailed > pos["sl_price"]:
                        pos["sl_price"] = trailed
                elif pos["side"] == "SELL" and ltp < pos.get("best_fav", pos["avg_price"]):
                    pos["best_fav"] = ltp
                    trailed = round(ltp * (1 + trail_pct / 100.0), 2)
                    if not pos.get("sl_price") or trailed < pos["sl_price"]:
                        pos["sl_price"] = trailed

            hit_reason = None
            if pos["side"] == "BUY":
                if pos.get("sl_price") and ltp <= pos["sl_price"]:
                    hit_reason = "Auto SL"
                elif pos.get("tp_price") and ltp >= pos["tp_price"]:
                    hit_reason = "Auto TP"
            else:
                if pos.get("sl_price") and ltp >= pos["sl_price"]:
                    hit_reason = "Auto SL"
                elif pos.get("tp_price") and ltp <= pos["tp_price"]:
                    hit_reason = "Auto TP"

            if hit_reason:
                sid = pos.get("strategy_id")
                reentry_rem = int(pos.get("reentry_rem") or 0)
                orig_side = pos["side"]
                orig_qty = pos["qty"]
                sl_pct = float(pos.get("sl_pct") or 0)
                exit_side = "SELL" if orig_side == "BUY" else "BUY"
                req = OrderRequest(symbol=sym, side=exit_side, qty=orig_qty)
                self.execute_sim_fill(req, ltp, self.next_order_id("AUTO"), f"AUTO ({hit_reason})")

                # Square-Off ALL strategy legs immediately if configured
                if hit_reason == "Auto SL" and sid and sid in self.algo_strategies:
                    s_cfg = self.algo_strategies[sid]
                    if s_cfg.get("sq_off_mode") == "ALL_LEGS":
                        await self.square_off_strategy(sid, "ONE-LEG-SL-SQOFF-ALL")
                        continue
                    elif s_cfg.get("sl_to_cost_other_leg"):
                        for other_sym, other_pos in self.positions.items():
                            if other_pos.get("strategy_id") == sid:
                                other_pos["sl_price"] = other_pos["avg_price"]

                # Re-entry on SL up to reentry_rem
                if hit_reason == "Auto SL" and reentry_rem > 0 and sid and self.algo_strategies.get(sid, {}).get("status") == "RUNNING":
                    sl_pts = round(ltp * (sl_pct / 100.0), 2) if sl_pct > 0 else 0.0
                    re_req = OrderRequest(symbol=sym, side=orig_side, qty=orig_qty, sl_points=sl_pts)
                    self.execute_sim_fill(
                        re_req,
                        ltp,
                        self.next_order_id("RE"),
                        "ALGO RE-ENTRY",
                        extra={"strategy_id": sid, "trail_pct": trail_pct, "reentry_rem": reentry_rem - 1, "sl_pct": sl_pct},
                    )

        # Check Strategy-Level Overall SL / Target & Protect The Profit Lock
        for sid, strat in list(self.algo_strategies.items()):
            if strat.get("status") != "RUNNING":
                continue
            live_strat_mtm = 0.0
            has_open = False
            for pos in self.positions.values():
                if pos.get("strategy_id") == sid:
                    has_open = True
                    ltp = self.ticks.get(pos["symbol"], {}).get("ltp", pos["avg_price"])
                    live_strat_mtm += ((ltp - pos["avg_price"]) if pos["side"] == "BUY" else (pos["avg_price"] - ltp)) * pos["qty"]
            if has_open:
                strat_total = float(strat.get("realized_pnl", 0.0)) + live_strat_mtm
                lock_trig = float(strat.get("lock_profit_trigger") or 0)
                lock_min = float(strat.get("lock_profit_min") or 0)
                if lock_trig > 0 and not strat.get("profit_locked") and strat_total >= lock_trig:
                    strat["profit_locked"] = True

                ov_sl = float(strat.get("overall_sl") or 0)
                ov_tp = float(strat.get("overall_tp") or 0)
                if ov_sl > 0 and strat_total <= -ov_sl:
                    await self.square_off_strategy(sid, "OVERALL-SL")
                elif ov_tp > 0 and strat_total >= ov_tp:
                    await self.square_off_strategy(sid, "OVERALL-TP")
                elif strat.get("profit_locked") and strat_total <= lock_min:
                    await self.square_off_strategy(sid, "PROFIT-LOCK-PROTECTED")

        # Enforce Account Daily MTM Kill-Switch & Profit Lock
        if not self.kill_switch_triggered and len(self.positions) > 0:
            total_pnl = self.realized_pnl + self.compute_mtm()
            if total_pnl <= -abs(self.daily_max_loss):
                self.kill_switch_triggered = True
                self.kill_reason = f"Daily Max Loss Hit ({total_pnl:.0f} <= -{self.daily_max_loss:.0f})"
                await self.square_off_all("KILL-SWITCH")
                save_risk_state(self.daily_max_loss, self.daily_profit_lock, self.realized_pnl, self.kill_switch_triggered, self.kill_reason)
            elif self.daily_profit_lock > 0 and total_pnl >= self.daily_profit_lock:
                self.kill_switch_triggered = True
                self.kill_reason = f"Daily Profit Target Locked (+{total_pnl:.0f})"
                await self.square_off_all("PROFIT-LOCK")
                save_risk_state(self.daily_max_loss, self.daily_profit_lock, self.realized_pnl, self.kill_switch_triggered, self.kill_reason)


init_db()
ensure_seeded_market_database()
engine = TradeEngineState()
_saved_risk = load_risk_state()
if _saved_risk:
    engine.daily_max_loss = float(_saved_risk.get("daily_max_loss", 5000.0))
    engine.daily_profit_lock = float(_saved_risk.get("daily_profit_lock", 10000.0))
    engine.realized_pnl = float(_saved_risk.get("realized_pnl", 0.0))
    engine.kill_switch_triggered = bool(_saved_risk.get("kill_switch_triggered", 0))
    engine.kill_reason = str(_saved_risk.get("kill_reason", ""))
engine.orders = fetch_recent_orders(40)
for _row in list_strategies_db():
    try:
        _cfg = json.loads(_row["config_json"])
        engine.algo_strategies[_row["id"]] = _cfg
    except Exception:
        pass


@app.on_event("startup")
async def start_tick_loop() -> None:
    async def loop() -> None:
        while True:
            await engine.step_market_ticks()
            if engine.clients:
                payload = json.dumps({
                    "type": "tick_snapshot",
                    "ts": int(time.time() * 1000),
                    "ticks": list(engine.ticks.values()),
                    "portfolio": engine.snapshot(),
                })
                dead = []
                for ws in engine.clients:
                    try:
                        await ws.send_text(payload)
                    except Exception:
                        dead.append(ws)
                for ws in dead:
                    if ws in engine.clients:
                        engine.clients.remove(ws)
            await asyncio.sleep(0.6)

    asyncio.create_task(loop())


@app.get("/api/health")
def health() -> Dict[str, Any]:
    creds = get_masked_credentials()
    return {"ok": True, "bridge": "TradeSim Trade Socket", "vault": creds, "live_armed": engine.live_armed}


@app.get("/api/broker/status")
def broker_status() -> Dict[str, Any]:
    return {"vault": get_masked_credentials(), "live_armed": engine.live_armed}


@app.post("/api/broker/save")
async def broker_save(req: BrokerSaveRequest) -> Dict[str, Any]:
    broker = req.broker.upper()
    existing = load_credentials()
    merged = {
        "broker": broker,
        "client_id": req.client_id.strip() or existing.get("client_id", ""),
        "api_key": req.api_key.strip() or existing.get("api_key", ""),
        "api_secret": req.api_secret.strip() or existing.get("api_secret", ""),
        "access_token": req.access_token.strip() or existing.get("access_token", ""),
        "static_ip_note": req.static_ip_note.strip() or existing.get("static_ip_note", ""),
    }
    verification = {"ok": True, "broker": broker, "profile_name": "Saved locally (Encrypted Vault)"}
    if req.verify_live and broker != "SANDBOX":
        verification = await verify_broker_connection(merged)
    masked = save_credentials(merged)
    return {"saved": True, "vault": masked, "verification": verification}


@app.post("/api/broker/exchange-kite")
async def broker_exchange_kite(req: KiteExchangeRequest) -> Dict[str, Any]:
    creds = load_credentials()
    api_key = creds.get("api_key", "")
    api_secret = creds.get("api_secret", "")
    if not api_key or not api_secret:
        raise HTTPException(status_code=400, detail="Save Zerodha api_key and api_secret in the vault first.")
    res = await exchange_zerodha_request_token(api_key, api_secret, req.request_token.strip())
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("error", "Token exchange failed"))
    creds["broker"] = "ZERODHA"
    creds["access_token"] = res["access_token"]
    masked = save_credentials(creds)
    return {"ok": True, "user_id": res.get("user_id", ""), "vault": masked}


@app.post("/api/broker/disconnect")
def broker_disconnect() -> Dict[str, Any]:
    clear_credentials()
    engine.live_armed = False
    return {"disconnected": True, "vault": get_masked_credentials()}


@app.post("/api/trading/arm")
def set_armed(req: ArmRequest) -> Dict[str, Any]:
    creds = load_credentials()
    if req.armed and creds.get("broker", "SANDBOX").upper() == "SANDBOX":
        raise HTTPException(status_code=400, detail="Live order arming requires a non-Sandbox broker API saved first.")
    engine.live_armed = bool(req.armed)
    return {"live_armed": engine.live_armed, "broker": creds.get("broker", "SANDBOX")}


@app.post("/api/risk/config")
def update_risk(req: RiskConfigRequest) -> Dict[str, Any]:
    engine.daily_max_loss = max(500.0, float(req.daily_max_loss))
    engine.daily_profit_lock = max(0.0, float(req.daily_profit_lock))
    if req.unlock_kill_switch:
        engine.kill_switch_triggered = False
        engine.kill_reason = ""
    return engine.snapshot()


@app.get("/api/portfolio/state")
def portfolio_state() -> Dict[str, Any]:
    return {"ticks": list(engine.ticks.values()), "portfolio": engine.snapshot()}


@app.post("/api/orders/place")
async def place_order(req: OrderRequest) -> Dict[str, Any]:
    if engine.kill_switch_triggered:
        raise HTTPException(status_code=423, detail=f"Kill-Switch active: {engine.kill_reason}. Reset risk guard to trade.")

    creds = load_credentials()
    broker = creds.get("broker", "SANDBOX").upper()
    ltp = engine.ticks.get(req.symbol, {}).get("ltp") or (req.price if req.price > 0 else 100.0)
    fill_price = req.price if (req.order_type.upper() == "LIMIT" and req.price > 0) else ltp

    if engine.live_armed and broker != "SANDBOX":
        live_res = await place_live_broker_order(creds, req.model_dump())
        if not live_res.get("ok"):
            raise HTTPException(status_code=502, detail=f"{broker} order rejected: {live_res.get('error')}")
        order_id = live_res["broker_order_id"]
        mode_label = f"{broker} LIVE"
    else:
        order_id = engine.next_order_id("SIM")
        mode_label = "SANDBOX"

    rec = engine.execute_sim_fill(req, fill_price, order_id, mode_label)
    return {"ok": True, "order": rec, "portfolio": engine.snapshot()}


@app.post("/api/orders/basket")
async def place_basket(req: BasketOrderRequest) -> Dict[str, Any]:
    if engine.kill_switch_triggered:
        raise HTTPException(status_code=423, detail=f"Kill-Switch active: {engine.kill_reason}")
    results = []
    for item in req.orders:
        res = await place_order(item)
        results.append(res["order"])
    return {"ok": True, "orders": results, "portfolio": engine.snapshot()}


@app.post("/api/orders/sl-to-cost")
def sl_to_cost() -> Dict[str, Any]:
    updated = 0
    for sym, pos in engine.positions.items():
        pos["sl_price"] = pos["avg_price"]
        updated += 1
    return {"ok": True, "updated": updated, "portfolio": engine.snapshot()}


@app.post("/api/orders/squareoff-all")
async def squareoff_all() -> Dict[str, Any]:
    closed = await engine.square_off_all("Panic Square-Off")
    return {"ok": True, "closed": closed, "portfolio": engine.snapshot()}


@app.get("/api/algo/status")
def algo_status() -> Dict[str, Any]:
    return {"strategies": engine.snapshot()["algo_strategies"]}


@app.post("/api/algo/deploy")
async def algo_deploy(req: AlgoDeployRequest) -> Dict[str, Any]:
    if not req.legs:
        raise HTTPException(status_code=400, detail="Strategy must have at least 1 option leg.")
    strat = await engine.deploy_algo_strategy(req)
    return {"ok": True, "strategy": strat, "portfolio": engine.snapshot()}


@app.post("/api/algo/{strategy_id}/toggle")
def algo_toggle(strategy_id: str) -> Dict[str, Any]:
    strat = engine.algo_strategies.get(strategy_id)
    if not strat:
        raise HTTPException(status_code=404, detail="Strategy not found")
    strat["status"] = "PAUSED" if strat["status"] == "RUNNING" else "RUNNING"
    upsert_strategy({
        "id": strat["id"],
        "name": strat["name"],
        "underlying": strat["underlying"],
        "mode": strat["mode"],
        "status": strat["status"],
        "config_json": json.dumps(strat),
        "trigger_count": strat.get("trigger_count", 0),
        "realized_pnl": strat.get("realized_pnl", 0.0),
        "created_at": strat["created_at"],
    })
    return {"ok": True, "strategy": strat, "portfolio": engine.snapshot()}


@app.post("/api/algo/{strategy_id}/squareoff")
async def algo_squareoff(strategy_id: str) -> Dict[str, Any]:
    if strategy_id not in engine.algo_strategies:
        raise HTTPException(status_code=404, detail="Strategy not found")
    closed = await engine.square_off_strategy(strategy_id, "Manual Algo Exit")
    return {"ok": True, "closed": closed, "portfolio": engine.snapshot()}


@app.delete("/api/algo/{strategy_id}")
async def algo_delete(strategy_id: str) -> Dict[str, Any]:
    if strategy_id in engine.algo_strategies:
        await engine.square_off_strategy(strategy_id, "Deleted")
        del engine.algo_strategies[strategy_id]
        delete_strategy_db(strategy_id)
    return {"ok": True, "portfolio": engine.snapshot()}


@app.get("/api/backtests")
def list_backtests() -> Dict[str, Any]:
    return {"runs": list_backtest_runs_db(20)}


@app.post("/api/backtests/save")
def save_backtest(req: BacktestSaveRequest) -> Dict[str, Any]:
    run_id = log_backtest_run({
        "strategy_name": req.strategy_name,
        "underlying": req.underlying,
        "sessions": req.sessions,
        "net_pnl": req.net_pnl,
        "win_rate": req.win_rate,
        "max_dd": req.max_dd,
        "summary_json": req.summary_json,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    })
    return {"ok": True, "id": run_id, "runs": list_backtest_runs_db(20)}


@app.post("/api/webhook/tradingview")
async def tradingview_webhook(req: TradingViewWebhookRequest) -> Dict[str, Any]:
    if req.secret.strip() != "TRADESIM-LOCAL-WEBHOOK":
        raise HTTPException(status_code=403, detail="Invalid webhook secret token.")
    if engine.kill_switch_triggered:
        raise HTTPException(status_code=423, detail=f"Kill-Switch active: {engine.kill_reason}")

    sym = req.symbol.strip().upper()
    action = req.action.strip().upper()
    if sym not in engine.ticks:
        engine.ticks[sym] = {"symbol": sym, "ltp": 150.0, "open": 150.0, "bid": 149.8, "ask": 150.2, "vol": 25000, "change_pct": 0.0}

    if action == "EXIT":
        pos = engine.positions.get(sym)
        if not pos:
            return {"ok": True, "message": f"No open position for {sym} to exit.", "portfolio": engine.snapshot()}
        exit_side = "SELL" if pos["side"] == "BUY" else "BUY"
        o_req = OrderRequest(symbol=sym, side=exit_side, qty=pos["qty"])
    elif action in ("BUY", "SELL"):
        o_req = OrderRequest(symbol=sym, side=action, qty=max(1, int(req.qty)), sl_points=req.sl_points, tp_points=req.tp_points)
    else:
        raise HTTPException(status_code=400, detail="Action must be BUY, SELL, or EXIT.")

    creds = load_credentials()
    broker = creds.get("broker", "SANDBOX").upper()
    ltp = engine.ticks[sym]["ltp"]
    order_id = engine.next_order_id("TV")
    mode_label = f"TV-WEBHOOK ({req.tag[:12]})"
    if engine.live_armed and broker != "SANDBOX":
        live_res = await place_live_broker_order(creds, o_req.model_dump())
        if live_res.get("ok"):
            order_id = live_res["broker_order_id"]
            mode_label = f"{broker} TV-LIVE"
    rec = engine.execute_sim_fill(o_req, ltp, order_id, mode_label)
    return {"ok": True, "order": rec, "portfolio": engine.snapshot()}


@app.get("/api/database/datasets")
def db_list_datasets() -> Dict[str, Any]:
    return {"stats": get_database_stats_db(), "datasets": list_market_datasets_db()}


@app.get("/api/database/bars/{dataset_key}")
def db_get_bars(dataset_key: str, limit: int = 12000) -> Dict[str, Any]:
    datasets = {d["dataset_key"]: d for d in list_market_datasets_db()}
    if dataset_key not in datasets:
        raise HTTPException(status_code=404, detail=f"Dataset {dataset_key} not found")
    bars = fetch_spot_vix_bars_db(dataset_key, limit=max(50, min(20000, int(limit))))
    return {"dataset": datasets[dataset_key], "bars": bars}


@app.post("/api/database/generate")
def db_generate_dataset(req: MarketDbGenerateRequest) -> Dict[str, Any]:
    key = "".join(ch if (ch.isalnum() or ch == "_") else "_" for ch in req.dataset_key.upper()).strip("_")[:48]
    if not key:
        key = f"CUSTOM_{int(time.time())}"
    meta, bars = generate_vix_spot_dataset(
        dataset_key=key,
        name=req.name.strip() or key,
        symbol=req.symbol.upper(),
        sessions=req.sessions,
        start_spot=req.start_spot,
        vix_mean=req.vix_mean,
        vix_vol=req.vix_vol,
        rho=req.rho,
        regime=req.regime,
        seed=req.seed,
    )
    upsert_market_dataset_and_bars(meta, bars)
    return {"ok": True, "dataset": meta, "stats": get_database_stats_db()}


@app.post("/api/database/import-csv")
def db_import_csv(req: MarketDbCsvImportRequest) -> Dict[str, Any]:
    key = "".join(ch if (ch.isalnum() or ch == "_") else "_" for ch in req.dataset_key.upper()).strip("_")[:48]
    if not key:
        key = f"CSV_{int(time.time())}"
    try:
        meta, bars = parse_csv_into_dataset(key, req.name.strip() or key, req.symbol.upper(), req.csv_text, req.default_vix)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    upsert_market_dataset_and_bars(meta, bars)
    return {"ok": True, "dataset": meta, "stats": get_database_stats_db()}


@app.delete("/api/database/datasets/{dataset_key}")
def db_delete_dataset(dataset_key: str) -> Dict[str, Any]:
    delete_market_dataset_db(dataset_key)
    return {"ok": True, "stats": get_database_stats_db(), "datasets": list_market_datasets_db()}


class FeedbackRequest(BaseModel):
    project: str = "tradesim-studio"
    pagePath: str = "/"
    pageTitle: str = ""
    author: str = "Guest User"
    category: str = "bug"
    sentiment: str = "improve"
    rating: int = 5
    comment: str


@app.get("/api/feedback")
def api_list_feedback(project: str = "tradesim-studio", limit: int = 50) -> Dict[str, Any]:
    return {"ok": True, "items": list_feedback_db(project=project, limit=max(1, min(100, int(limit))))}


@app.post("/api/feedback")
def api_create_feedback(req: FeedbackRequest) -> Dict[str, Any]:
    if not req.comment.strip():
        raise HTTPException(status_code=400, detail="Comment cannot be empty")
    return {"ok": True, "item": add_feedback_db(req.model_dump())}


@app.post("/api/feedback/{item_id}/upvote")
def api_upvote_feedback(item_id: int) -> Dict[str, Any]:
    item = upvote_feedback_db(item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Feedback item not found")
    return {"ok": True, "item": item}


@app.websocket("/ws/ticks")
async def ws_ticks(websocket: WebSocket) -> None:
    await websocket.accept()
    engine.clients.append(websocket)
    try:
        await websocket.send_text(json.dumps({
            "type": "tick_snapshot",
            "ts": int(time.time() * 1000),
            "ticks": list(engine.ticks.values()),
            "portfolio": engine.snapshot(),
        }))
        while True:
            # Keep socket alive and accept optional symbol subscribe messages
            msg = await websocket.receive_text()
            try:
                data = json.loads(msg)
                if data.get("action") == "add_symbol" and data.get("symbol"):
                    sym = str(data["symbol"]).upper().strip()
                    if sym and sym not in engine.ticks:
                        base = float(data.get("ltp") or 150.0)
                        engine.ticks[sym] = {"symbol": sym, "ltp": base, "open": base, "bid": base - 0.1, "ask": base + 0.1, "vol": 10000, "change_pct": 0.0}
            except Exception:
                pass
    except WebSocketDisconnect:
        if websocket in engine.clients:
            engine.clients.remove(websocket)
