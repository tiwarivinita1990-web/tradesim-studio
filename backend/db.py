import sqlite3
from pathlib import Path
from typing import Any, Dict, List

DB_PATH = Path(__file__).resolve().parent / "tradesim.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_id TEXT NOT NULL,
                symbol TEXT NOT NULL,
                side TEXT NOT NULL,
                qty INTEGER NOT NULL,
                price REAL NOT NULL,
                mode TEXT NOT NULL,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS risk_config (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                daily_max_loss REAL NOT NULL DEFAULT 5000.0,
                daily_profit_lock REAL NOT NULL DEFAULT 10000.0,
                realized_pnl REAL NOT NULL DEFAULT 0.0,
                kill_switch_triggered INTEGER NOT NULL DEFAULT 0,
                kill_reason TEXT NOT NULL DEFAULT ''
            );

            INSERT OR IGNORE INTO risk_config (id, daily_max_loss, daily_profit_lock, realized_pnl, kill_switch_triggered, kill_reason)
            VALUES (1, 5000.0, 10000.0, 0.0, 0, '');

            CREATE TABLE IF NOT EXISTS strategies (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                underlying TEXT NOT NULL,
                mode TEXT NOT NULL,
                status TEXT NOT NULL,
                config_json TEXT NOT NULL,
                trigger_count INTEGER NOT NULL DEFAULT 0,
                realized_pnl REAL NOT NULL DEFAULT 0.0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS backtest_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                strategy_name TEXT NOT NULL,
                underlying TEXT NOT NULL,
                sessions INTEGER NOT NULL,
                net_pnl REAL NOT NULL,
                win_rate REAL NOT NULL,
                max_dd REAL NOT NULL,
                summary_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )


def log_order(rec: Dict[str, Any]) -> None:
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO orders (order_id, symbol, side, qty, price, mode, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (rec["order_id"], rec["symbol"], rec["side"], rec["qty"], rec["price"], rec["mode"], rec["status"], rec["time"]),
        )


def fetch_recent_orders(limit: int = 40) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT order_id, symbol, side, qty, price, mode, status, created_at AS time FROM orders ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [dict(r) for r in rows]


def save_risk_state(daily_max_loss: float, daily_profit_lock: float, realized_pnl: float, kill_triggered: bool, kill_reason: str) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE risk_config
            SET daily_max_loss = ?, daily_profit_lock = ?, realized_pnl = ?, kill_switch_triggered = ?, kill_reason = ?
            WHERE id = 1
            """,
            (daily_max_loss, daily_profit_lock, realized_pnl, 1 if kill_triggered else 0, kill_reason),
        )


def load_risk_state() -> Dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM risk_config WHERE id = 1").fetchone()
        return dict(row) if row else {}


def upsert_strategy(strat: Dict[str, Any]) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO strategies (id, name, underlying, mode, status, config_json, trigger_count, realized_pnl, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                underlying = excluded.underlying,
                mode = excluded.mode,
                status = excluded.status,
                config_json = excluded.config_json,
                trigger_count = excluded.trigger_count,
                realized_pnl = excluded.realized_pnl
            """,
            (
                strat["id"],
                strat["name"],
                strat["underlying"],
                strat["mode"],
                strat["status"],
                strat["config_json"],
                int(strat.get("trigger_count", 0)),
                float(strat.get("realized_pnl", 0.0)),
                strat["created_at"],
            ),
        )


def list_strategies_db() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM strategies ORDER BY created_at DESC").fetchall()
        return [dict(r) for r in rows]


def delete_strategy_db(strategy_id: str) -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM strategies WHERE id = ?", (strategy_id,))


def log_backtest_run(rec: Dict[str, Any]) -> int:
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO backtest_runs (strategy_name, underlying, sessions, net_pnl, win_rate, max_dd, summary_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec["strategy_name"],
                rec["underlying"],
                int(rec["sessions"]),
                float(rec["net_pnl"]),
                float(rec["win_rate"]),
                float(rec["max_dd"]),
                rec["summary_json"],
                rec["created_at"],
            ),
        )
        return int(cur.lastrowid or 0)


def list_backtest_runs_db(limit: int = 20) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, strategy_name, underlying, sessions, net_pnl, win_rate, max_dd, summary_json, created_at FROM backtest_runs ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [dict(r) for r in rows]

