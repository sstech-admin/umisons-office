"""
Zerodha REST LTP Fetcher

Fetches Last Traded Price for all NIFTY 50 stocks + NIFTY index + India VIX
using the Zerodha KiteConnect quote/ltp REST endpoint.

Used when:
  - WS just connected but no ticks have arrived yet (market closed / holiday)
  - Periodic refresh while market is closed (every 5 minutes)

Zerodha LTP endpoint:
  GET https://api.kite.trade/quote/ltp
  Query params: i=NSE:RELIANCE&i=NSE:HDFCBANK&...  (repeated 'i' params)
  Headers:
    Authorization: token {api_key}:{access_token}
    X-Kite-Version: 3
  Response:
    {
      "status": "success",
      "data": {
        "NSE:RELIANCE": {"instrument_token": 738561, "last_price": 1456.70},
        ...
      }
    }
"""
import logging
from typing import Optional

import certifi
import httpx

from services.nifty50 import NIFTY50, SYM_TO_LTP_SYM

logger = logging.getLogger(__name__)

LTP_URL = "https://api.kite.trade/quote/ltp"

# Zerodha accepts max 200 instruments per call — we have 52 (50 stocks + index + VIX)
_INDEX_SYMS = ["NSE:NIFTY 50", "NSE:INDIA VIX"]
_STOCK_SYMS = [s["ltp_sym"] for s in NIFTY50]
ALL_LTP_SYMS = _INDEX_SYMS + _STOCK_SYMS

# Reverse map: "NSE:RELIANCE" → "RELIANCE"
_LTP_SYM_TO_SYM = {s["ltp_sym"]: s["sym"] for s in NIFTY50}


async def fetch_ltp(api_key: str, access_token: str) -> Optional[dict]:
    """
    Call Zerodha REST LTP API and return:
      {
        "nifty":  <float>,
        "vix":    <float>,
        "stocks": { sym: ltp, ... }
      }
    Returns None on any error.
    """
    try:
        headers = {
            "Authorization": f"token {api_key}:{access_token}",
            "X-Kite-Version": "3",
            "Accept": "application/json",
        }
        # Zerodha requires repeated 'i' params, not comma-separated
        params = [("i", sym) for sym in ALL_LTP_SYMS]

        async with httpx.AsyncClient(timeout=10, verify=certifi.where()) as client:
            resp = await client.get(LTP_URL, params=params, headers=headers)

        if resp.status_code == 401:
            logger.warning("LTP fetch: token expired or invalid (401)")
            return None
        if resp.status_code == 403:
            logger.warning("LTP fetch: HTTP 403 — invalid api_key or access_token. "
                           "Generate a fresh access_token at developers.kite.trade")
            return None
        if not resp.is_success:
            logger.warning(f"LTP fetch: HTTP {resp.status_code} — {resp.text[:200]}")
            return None

        body = resp.json()
        if body.get("status") != "success":
            logger.warning(f"LTP fetch: non-success status — {body}")
            return None

        data = body.get("data", {})
        if not data:
            logger.warning("LTP fetch: empty data in response")
            return None

        result: dict = {"nifty": None, "vix": None, "stocks": {}}

        for ltp_sym, entry in data.items():
            price = entry.get("last_price")
            if not price:
                continue

            if ltp_sym == "NSE:NIFTY 50":
                result["nifty"] = float(price)
            elif ltp_sym == "NSE:INDIA VIX":
                result["vix"] = float(price)
            else:
                sym = _LTP_SYM_TO_SYM.get(ltp_sym)
                if sym:
                    result["stocks"][sym] = float(price)

        logger.info(
            f"LTP fetch OK — NIFTY={result['nifty']} VIX={result['vix']} "
            f"stocks={len(result['stocks'])}/50"
        )
        return result

    except Exception as e:
        logger.warning(f"LTP fetch error: {e}")
        return None
