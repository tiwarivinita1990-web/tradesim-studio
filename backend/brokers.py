import hashlib
from typing import Any, Dict
import httpx


async def verify_broker_connection(creds: Dict[str, Any]) -> Dict[str, Any]:
    broker = (creds.get("broker") or "SANDBOX").upper()
    if broker == "SANDBOX":
        return {"ok": True, "broker": "SANDBOX", "profile_name": "Simulated Live Desk (Zero Risk)"}

    access_token = (creds.get("access_token") or "").strip()
    api_key = (creds.get("api_key") or "").strip()
    client_id = (creds.get("client_id") or "").strip()

    if not access_token:
        return {"ok": False, "broker": broker, "error": "Access token missing for live verification."}

    timeout = httpx.Timeout(8.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        try:
            if broker == "ZERODHA":
                if not api_key:
                    return {"ok": False, "broker": broker, "error": "Kite API Key required."}
                r = await client.get(
                    "https://api.kite.trade/user/profile",
                    headers={"X-Kite-Version": "3", "Authorization": f"token {api_key}:{access_token}"},
                )
                data = r.json()
                if r.status_code == 200 and data.get("status") == "success":
                    return {"ok": True, "broker": broker, "profile_name": data["data"].get("user_name", "Zerodha User")}
                return {"ok": False, "broker": broker, "error": data.get("message", f"HTTP {r.status_code}")}

            if broker == "DHAN":
                r = await client.get(
                    "https://api.dhan.co/v2/fundlimit",
                    headers={"access-token": access_token, "Accept": "application/json"},
                )
                data = r.json()
                if r.status_code == 200:
                    return {"ok": True, "broker": broker, "profile_name": f"Dhan Client {client_id or data.get('dhanClientId', '')}"}
                return {"ok": False, "broker": broker, "error": data.get("errorMessage", f"HTTP {r.status_code}")}

            if broker == "UPSTOX":
                r = await client.get(
                    "https://api.upstox.com/v2/user/profile",
                    headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"},
                )
                data = r.json()
                if r.status_code == 200 and data.get("status") == "success":
                    return {"ok": True, "broker": broker, "profile_name": data.get("data", {}).get("user_name", "Upstox User")}
                return {"ok": False, "broker": broker, "error": str(data.get("errors") or f"HTTP {r.status_code}")}

            if broker == "FYERS":
                if not api_key:
                    return {"ok": False, "broker": broker, "error": "FYERS App ID required in API Key field."}
                r = await client.get(
                    "https://api-t1.fyers.in/api/v3/profile",
                    headers={"Authorization": f"{api_key}:{access_token}"},
                )
                data = r.json()
                if r.status_code == 200 and data.get("s") == "ok":
                    return {"ok": True, "broker": broker, "profile_name": data.get("data", {}).get("name", "FYERS User")}
                return {"ok": False, "broker": broker, "error": data.get("message", f"HTTP {r.status_code}")}
        except Exception as exc:
            return {"ok": False, "broker": broker, "error": f"Connection check failed: {exc}"}

    return {"ok": False, "broker": broker, "error": f"Unsupported broker: {broker}"}


async def exchange_zerodha_request_token(api_key: str, api_secret: str, request_token: str) -> Dict[str, Any]:
    checksum = hashlib.sha256(f"{api_key}{request_token}{api_secret}".encode("utf-8")).hexdigest()
    async with httpx.AsyncClient(timeout=10.0) as client:
        r = await client.post(
            "https://api.kite.trade/session/token",
            headers={"X-Kite-Version": "3"},
            data={"api_key": api_key, "request_token": request_token, "checksum": checksum},
        )
        data = r.json()
        if r.status_code == 200 and data.get("status") == "success":
            return {"ok": True, "access_token": data["data"]["access_token"], "user_id": data["data"].get("user_id", "")}
        return {"ok": False, "error": data.get("message", f"HTTP {r.status_code}")}


async def place_live_broker_order(creds: Dict[str, Any], order: Dict[str, Any]) -> Dict[str, Any]:
    broker = (creds.get("broker") or "SANDBOX").upper()
    access_token = (creds.get("access_token") or "").strip()
    api_key = (creds.get("api_key") or "").strip()
    client_id = (creds.get("client_id") or "").strip()

    symbol = order["symbol"]
    side = order["side"].upper()  # BUY or SELL
    qty = int(order["qty"])
    order_type = order.get("order_type", "MARKET").upper()
    price = float(order.get("price") or 0)
    exchange = order.get("exchange", "NFO").upper()
    product = order.get("product", "NRML").upper()

    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            if broker == "ZERODHA":
                payload = {
                    "tradingsymbol": symbol,
                    "exchange": exchange,
                    "transaction_type": side,
                    "order_type": order_type,
                    "quantity": str(qty),
                    "product": product,
                    "validity": "DAY",
                }
                if order_type == "LIMIT" and price > 0:
                    payload["price"] = str(price)
                r = await client.post(
                    "https://api.kite.trade/orders/regular",
                    headers={"X-Kite-Version": "3", "Authorization": f"token {api_key}:{access_token}"},
                    data=payload,
                )
                data = r.json()
                if r.status_code == 200 and data.get("status") == "success":
                    return {"ok": True, "broker_order_id": data["data"]["order_id"]}
                return {"ok": False, "error": data.get("message", f"HTTP {r.status_code}")}

            if broker == "DHAN":
                dhan_ex = "NSE_FNO" if exchange == "NFO" else ("NSE_EQ" if exchange == "NSE" else "BSE_FNO")
                payload = {
                    "dhanClientId": client_id,
                    "transactionType": side,
                    "exchangeSegment": dhan_ex,
                    "productType": "MARGIN" if product == "NRML" else "INTRADAY",
                    "orderType": order_type,
                    "validity": "DAY",
                    "securityId": str(order.get("security_id") or symbol),
                    "quantity": qty,
                    "price": price if order_type == "LIMIT" else 0,
                }
                r = await client.post(
                    "https://api.dhan.co/v2/orders",
                    headers={"access-token": access_token, "Content-Type": "application/json"},
                    json=payload,
                )
                data = r.json()
                if r.status_code in (200, 202) and data.get("orderId"):
                    return {"ok": True, "broker_order_id": data["orderId"]}
                return {"ok": False, "error": data.get("errorMessage", f"HTTP {r.status_code}")}

            if broker == "UPSTOX":
                payload = {
                    "quantity": qty,
                    "product": "D" if product == "NRML" else "I",
                    "validity": "DAY",
                    "price": price if order_type == "LIMIT" else 0,
                    "instrument_token": order.get("security_id") or symbol,
                    "order_type": order_type,
                    "transaction_type": side,
                    "disclosed_quantity": 0,
                    "trigger_price": 0,
                    "is_amo": False,
                    "slice": True,
                }
                r = await client.post(
                    "https://api-hft.upstox.com/v3/order/place",
                    headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json", "Accept": "application/json"},
                    json=payload,
                )
                data = r.json()
                if r.status_code == 200 and data.get("status") == "success":
                    ids = data.get("data", {}).get("order_ids", [])
                    return {"ok": True, "broker_order_id": ids[0] if ids else "UPSTOX-OK"}
                return {"ok": False, "error": str(data.get("errors") or f"HTTP {r.status_code}")}

            if broker == "FYERS":
                payload = {
                    "symbol": symbol,
                    "qty": qty,
                    "type": 2 if order_type == "MARKET" else 1,
                    "side": 1 if side == "BUY" else -1,
                    "productType": "MARGIN" if product == "NRML" else "INTRADAY",
                    "limitPrice": price if order_type == "LIMIT" else 0,
                    "stopPrice": 0,
                    "validity": "DAY",
                    "disclosedQty": 0,
                    "offlineOrder": False,
                }
                r = await client.post(
                    "https://api-t1.fyers.in/api/v3/orders/sync",
                    headers={"Authorization": f"{api_key}:{access_token}", "Content-Type": "application/json"},
                    json=payload,
                )
                data = r.json()
                if r.status_code == 200 and data.get("s") == "ok":
                    return {"ok": True, "broker_order_id": data.get("id", "FYERS-OK")}
                return {"ok": False, "error": data.get("message", f"HTTP {r.status_code}")}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    return {"ok": False, "error": f"Live execution not configured for {broker}"}
