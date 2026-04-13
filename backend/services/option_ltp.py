"""
Zerodha NFO Option LTP Fetcher

Builds the correct NFO trading symbol for a NIFTY option (weekly or monthly expiry),
fetches live LTP from Zerodha REST API, and returns both the price and the
instrument_token (which the caller can subscribe to on the live WebSocket feed).

NIFTY Option Symbol Formats (Zerodha NFO):
  Weekly  expiry (Tuesday since Sep 2025):
                  NIFTY{YY}{M}{DD}{STRIKE}{TYPE}
                  e.g. NIFTY2641424500CE  (Apr 14 2026, 24500 CE)
  Monthly expiry: NIFTY{YY}{MMM}{STRIKE}{TYPE}
                  e.g. NIFTY26APR24500CE  (April 2026 monthly, 24500 CE)

Month codes for weekly symbols:
  Jan=1, Feb=2, Mar=3, Apr=4, May=5, Jun=6, Jul=7, Aug=8, Sep=9,
  Oct=O, Nov=N, Dec=D
"""
import logging
from datetime import date, timedelta
from typing import Optional, Tuple

import certifi
import httpx

logger = logging.getLogger(__name__)

LTP_URL = "https://api.kite.trade/quote/ltp"

# Single-char month codes used in Zerodha weekly NFO symbols
_MONTH_CHAR = {
    1: "1", 2: "2", 3: "3", 4: "4", 5: "5", 6: "6",
    7: "7", 8: "8", 9: "9", 10: "O", 11: "N", 12: "D",
}
# 3-char month abbreviations used in monthly expiry symbols
_MONTH_ABBR = {
    1: "JAN", 2: "FEB", 3: "MAR",  4: "APR",
    5: "MAY", 6: "JUN", 7: "JUL",  8: "AUG",
    9: "SEP", 10: "OCT", 11: "NOV", 12: "DEC",
}


def _nearest_expiry_day(from_date: Optional[date] = None) -> date:
    """
    Return the nearest upcoming NIFTY weekly expiry day.
    Since Sep 2025, NSE moved NIFTY weekly expiry from Thursday to Tuesday.
    If today is expiry day, return today (contract still active).
    """
    d = from_date or date.today()
    # weekday(): Mon=0, Tue=1 … Sun=6
    # NIFTY expiry = Tuesday (weekday 1)
    days_ahead = (1 - d.weekday()) % 7
    if days_ahead == 0:
        return d  # today is Tuesday = expiry day
    return d + timedelta(days=days_ahead)


def _is_last_expiry_of_month(d: date) -> bool:
    """True if d is the last Tuesday of its calendar month (= monthly expiry)."""
    return (d + timedelta(days=7)).month != d.month


def _nifty_option_symbol(strike: int, option_type: str, expiry: date) -> str:
    """
    Build the Zerodha NFO trading symbol for a NIFTY option.

    Examples:
      _nifty_option_symbol(24500, "CE", date(2026, 4, 17))  → "NIFTY2641724500CE"
      _nifty_option_symbol(24500, "CE", date(2026, 4, 24))  → "NIFTY26APR24500CE"  (monthly)
    """
    yy = str(expiry.year)[-2:]
    st = str(strike)
    ot = option_type.upper()  # "CE" or "PE"

    if _is_last_expiry_of_month(expiry):
        # Monthly expiry — 3-letter month abbreviation
        mon = _MONTH_ABBR[expiry.month]
        return f"NIFTY{yy}{mon}{st}{ot}"
    else:
        # Weekly expiry — single-char month + 2-digit day
        m  = _MONTH_CHAR[expiry.month]
        dd = f"{expiry.day:02d}"
        return f"NIFTY{yy}{m}{dd}{st}{ot}"


async def fetch_nifty_option_ltp(
    api_key: str,
    access_token: str,
    strike: int,
    option_type: str,
) -> Tuple[Optional[float], Optional[int]]:
    """
    Fetch the live LTP for a NIFTY option from Zerodha REST API.

    Tries up to 3 consecutive weekly/monthly expiries so that the correct
    active contract is found even near expiry day.

    Returns:
        (ltp: float, instrument_token: int)  on success
        (None, None)                          on any failure
    """
    if not api_key or not access_token:
        logger.debug("Option LTP: no credentials — skipping")
        return None, None

    headers = {
        "Authorization": f"token {api_key}:{access_token}",
        "X-Kite-Version": "3",
        "Accept": "application/json",
    }

    expiry = _nearest_expiry_day()
    for attempt in range(3):
        symbol  = _nifty_option_symbol(strike, option_type, expiry)
        nfo_sym = f"NFO:{symbol}"
        try:
            async with httpx.AsyncClient(timeout=5, verify=certifi.where()) as client:
                resp = await client.get(LTP_URL, params=[("i", nfo_sym)], headers=headers)

            if resp.status_code in (401, 403):
                logger.warning("Option LTP: auth error — invalid credentials")
                return None, None

            if resp.is_success:
                body = resp.json()
                if body.get("status") == "success":
                    entry = body.get("data", {}).get(nfo_sym)
                    if entry:
                        ltp   = entry.get("last_price")
                        token = entry.get("instrument_token")
                        if ltp:
                            logger.info(
                                f"Option LTP: {nfo_sym} = ₹{float(ltp):.2f}"
                                f"{' token=' + str(token) if token else ''}"
                            )
                            return float(ltp), (int(token) if token else None)
                        logger.debug(f"Option LTP: {nfo_sym} has no last_price in response")
                    else:
                        logger.debug(f"Option LTP: {nfo_sym} not found in data — trying next expiry")
                else:
                    logger.debug(f"Option LTP: non-success body for {nfo_sym}: {body}")
            else:
                logger.debug(f"Option LTP: HTTP {resp.status_code} for {nfo_sym}")

        except httpx.TimeoutException:
            logger.warning(f"Option LTP: timeout for {nfo_sym}")
            return None, None
        except Exception as e:
            logger.warning(f"Option LTP: error for {nfo_sym}: {e}")
            return None, None

        # Advance to next Thursday and retry
        expiry += timedelta(days=7)

    logger.warning(f"Option LTP: exhausted expiries for NIFTY {strike} {option_type}")
    return None, None
