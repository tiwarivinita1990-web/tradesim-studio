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

            CREATE TABLE IF NOT EXISTS market_datasets (
                dataset_key TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                symbol TEXT NOT NULL,
                timeframe TEXT NOT NULL,
                source_type TEXT NOT NULL,
                sessions INTEGER NOT NULL,
                bar_count INTEGER NOT NULL,
                vix_mean REAL NOT NULL,
                vix_min REAL NOT NULL,
                vix_max REAL NOT NULL,
                spot_start REAL NOT NULL,
                spot_end REAL NOT NULL,
                rho REAL NOT NULL DEFAULT -0.68,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS spot_vix_bars (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                dataset_key TEXT NOT NULL,
                bar_idx INTEGER NOT NULL,
                ts INTEGER NOT NULL,
                trade_date TEXT NOT NULL,
                bar_time TEXT NOT NULL,
                day_of_week TEXT NOT NULL,
                dte INTEGER NOT NULL,
                is_expiry INTEGER NOT NULL DEFAULT 0,
                open REAL NOT NULL,
                high REAL NOT NULL,
                low REAL NOT NULL,
                close REAL NOT NULL,
                volume INTEGER NOT NULL,
                india_vix REAL NOT NULL,
                regime TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_spot_vix_key_ts
            ON spot_vix_bars (dataset_key, ts);

            CREATE TABLE IF NOT EXISTS customer_feedback (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project TEXT NOT NULL,
                page_path TEXT NOT NULL DEFAULT '/',
                page_title TEXT NOT NULL DEFAULT '',
                author TEXT NOT NULL DEFAULT 'Guest User',
                category TEXT NOT NULL DEFAULT 'bug',
                sentiment TEXT NOT NULL DEFAULT 'improve',
                rating INTEGER NOT NULL DEFAULT 5,
                comment TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Open',
                upvotes INTEGER NOT NULL DEFAULT 0,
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


def upsert_market_dataset_and_bars(meta: Dict[str, Any], bars: List[Dict[str, Any]]) -> None:
    key = meta["dataset_key"]
    with get_conn() as conn:
        conn.execute("DELETE FROM spot_vix_bars WHERE dataset_key = ?", (key,))
        conn.execute(
            """
            INSERT INTO market_datasets (
                dataset_key, name, symbol, timeframe, source_type, sessions, bar_count,
                vix_mean, vix_min, vix_max, spot_start, spot_end, rho, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(dataset_key) DO UPDATE SET
                name = excluded.name,
                symbol = excluded.symbol,
                timeframe = excluded.timeframe,
                source_type = excluded.source_type,
                sessions = excluded.sessions,
                bar_count = excluded.bar_count,
                vix_mean = excluded.vix_mean,
                vix_min = excluded.vix_min,
                vix_max = excluded.vix_max,
                spot_start = excluded.spot_start,
                spot_end = excluded.spot_end,
                rho = excluded.rho,
                created_at = excluded.created_at
            """,
            (
                key,
                meta["name"],
                meta["symbol"],
                meta["timeframe"],
                meta["source_type"],
                int(meta["sessions"]),
                int(meta["bar_count"]),
                float(meta["vix_mean"]),
                float(meta["vix_min"]),
                float(meta["vix_max"]),
                float(meta["spot_start"]),
                float(meta["spot_end"]),
                float(meta.get("rho", -0.68)),
                meta["created_at"],
            ),
        )
        conn.executemany(
            """
            INSERT INTO spot_vix_bars (
                dataset_key, bar_idx, ts, trade_date, bar_time, day_of_week,
                dte, is_expiry, open, high, low, close, volume, india_vix, regime
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    key,
                    int(b["bar_idx"]),
                    int(b["ts"]),
                    b["trade_date"],
                    b["bar_time"],
                    b["day_of_week"],
                    int(b["dte"]),
                    int(b["is_expiry"]),
                    float(b["open"]),
                    float(b["high"]),
                    float(b["low"]),
                    float(b["close"]),
                    int(b["volume"]),
                    float(b["india_vix"]),
                    b["regime"],
                )
                for b in bars
            ],
        )


def list_market_datasets_db() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM market_datasets ORDER BY created_at DESC, dataset_key ASC").fetchall()
        return [dict(r) for r in rows]


def fetch_spot_vix_bars_db(dataset_key: str, limit: int = 12000) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        total_row = conn.execute("SELECT COUNT(*) AS c FROM spot_vix_bars WHERE dataset_key = ?", (dataset_key,)).fetchone()
        total = int(total_row["c"]) if total_row else 0
        offset = max(0, total - int(limit))
        rows = conn.execute(
            """
            SELECT bar_idx, ts, trade_date, bar_time, day_of_week, dte, is_expiry,
                   open, high, low, close, volume, india_vix, regime
            FROM spot_vix_bars
            WHERE dataset_key = ?
            ORDER BY ts ASC
            LIMIT ? OFFSET ?
            """,
            (dataset_key, int(limit), offset),
        ).fetchall()
        return [dict(r) for r in rows]


def delete_market_dataset_db(dataset_key: str) -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM spot_vix_bars WHERE dataset_key = ?", (dataset_key,))
        conn.execute("DELETE FROM market_datasets WHERE dataset_key = ?", (dataset_key,))


def get_database_stats_db() -> Dict[str, Any]:
    size_kb = round(DB_PATH.stat().st_size / 1024.0, 1) if DB_PATH.exists() else 0.0
    with get_conn() as conn:
        ds_cnt = conn.execute("SELECT COUNT(*) AS c FROM market_datasets").fetchone()["c"]
        bar_cnt = conn.execute("SELECT COUNT(*) AS c FROM spot_vix_bars").fetchone()["c"]
        bt_cnt = conn.execute("SELECT COUNT(*) AS c FROM backtest_runs").fetchone()["c"]
    return {
        "db_file": DB_PATH.name,
        "size_kb": size_kb,
        "datasets": int(ds_cnt),
        "total_bars": int(bar_cnt),
        "saved_backtests": int(bt_cnt),
    }


def list_feedback_db(project: str = "tradesim-studio", limit: int = 50) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, project, page_path AS pagePath, page_title AS pageTitle,
                   author, category, sentiment, rating, comment, status, upvotes,
                   created_at AS createdAt
            FROM customer_feedback
            WHERE project = ?
            ORDER BY id DESC
            LIMIT ?
            """,
            (project, int(limit)),
        ).fetchall()
    return [dict(r) for r in rows]


def add_feedback_db(data: Dict[str, Any]) -> Dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO customer_feedback
                (project, page_path, page_title, author, category, sentiment, rating, comment, status, upvotes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open', 0, datetime('now'))
            """,
            (
                str(data.get("project") or "tradesim-studio")[:64],
                str(data.get("pagePath") or "/")[:240],
                str(data.get("pageTitle") or "")[:200],
                str(data.get("author") or "Guest User")[:80],
                str(data.get("category") or "bug")[:32],
                str(data.get("sentiment") or "improve")[:24],
                max(1, min(5, int(data.get("rating") or 5))),
                str(data.get("comment") or "")[:2000],
            ),
        )
        row = conn.execute(
            """
            SELECT id, project, page_path AS pagePath, page_title AS pageTitle,
                   author, category, sentiment, rating, comment, status, upvotes,
                   created_at AS createdAt
            FROM customer_feedback WHERE id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
    return dict(row)


def upvote_feedback_db(item_id: int) -> Dict[str, Any] | None:
    with get_conn() as conn:
        conn.execute("UPDATE customer_feedback SET upvotes = upvotes + 1 WHERE id = ?", (int(item_id),))
        row = conn.execute(
            """
            SELECT id, project, page_path AS pagePath, page_title AS pageTitle,
                   author, category, sentiment, rating, comment, status, upvotes,
                   created_at AS createdAt
            FROM customer_feedback WHERE id = ?
            """,
            (int(item_id),),
        ).fetchone()
    return dict(row) if row else None



