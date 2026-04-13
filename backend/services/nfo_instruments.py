"""
NFO Instruments Loader

Fetches the Zerodha NFO instruments CSV once per session and builds a
token lookup table for NIFTY options at the nearest expiry.

Flow:
  1.  load_nfo_instruments(api_key, access_token, atm_center) is called
      once after Zerodha connects.
  2.  It fetches  GET https://api.kite.trade/instruments/NFO
      (plain CSV, no auth required — but we send it anyway for consistency).
  3.  Filters NIFTY options at the nearest upcoming expiry, ±N strikes
      around the supplied ATM centre.
  4.  Returns the list of instrument_tokens so the caller can subscribe
      them to the live WebSocket.

After loading, the engine calls is_option_token(token) and
get_option_token(strike, type) to route incoming WebSocket ticks.
"""
import csv
import io
import logging
from datetime import date, timedelta
from typing import Dict, List, Optional, Tuple

import certifi
import httpx

logger = logging.getLogger(__name__)

INSTRUMENTS_URL = "https://api.kite.trade/instruments/NFO"

# ── Module-level cache (populated by load_nfo_instruments) ────────────────────

# (strike: int, option_type: str) → instrument_token: int
_token_by_strike: Dict[Tuple[int, str], int] = {}

# instrument_token → {"strike": int, "type": str, "expiry": date}
_info_by_token: Dict[int, dict] = {}

# Nearest expiry loaded
_nearest_expiry: Optional[date] = None
_loaded: bool = False


# ── Public helpers ─────────────────────────────────────────────────────────────

def is_option_token(token: int) -> bool:
    """Return True if token belongs to a loaded NIFTY option."""
    return token in _info_by_token


def get_option_token(strike: int, option_type: str) -> Optional[int]:
    """Look up the instrument_token for NIFTY {strike} {option_type}."""
    return _token_by_strike.get((int(strike), option_type.upper()))


def get_option_info(token: int) -> Optional[dict]:
    """Return {"strike", "type", "expiry"} for a loaded option token."""
    return _info_by_token.get(token)


def get_all_tokens() -> List[int]:
    """Return all loaded option instrument_tokens (for WebSocket subscription)."""
    return list(_info_by_token.keys())


def get_nearest_expiry() -> Optional[date]:
    return _nearest_expiry


def is_loaded() -> bool:
    return _loaded


def reload_around(atm_center: int, strike_width: int = 15):
    """
    Subset the already-loaded instruments to a new ATM centre.
    Useful if NIFTY has moved far since the initial load.
    (No network call — works within the already-fetched data.)
    """
    global _token_by_strike, _info_by_token
    if not _loaded:
        return
    strike_min = atm_center - strike_width * 50
    strike_max = atm_center + strike_width * 50
    _token_by_strike = {
        k: v for k, v in _token_by_strike.items()
        if strike_min <= k[0] <= strike_max
    }
    _info_by_token = {
        token: info for token, info in _info_by_token.items()
        if strike_min <= info["strike"] <= strike_max
    }
    logger.info(
        f"NFO instruments re-filtered to ATM {atm_center} "
        f"±{strike_width} strikes → {len(_info_by_token)} tokens"
    )


# ── Main loader ────────────────────────────────────────────────────────────────

async def load_nfo_instruments(
    api_key: str,
    access_token: str,
    atm_center: int = 24000,
    strike_width: int = 15,
) -> bool:
    """
    Fetch and cache NFO NIFTY option tokens for the nearest active expiry.

    atm_center:   approximate current NIFTY level (used to restrict loaded strikes)
    strike_width: number of 50-pt strike steps above & below centre to include
                  (15 means ATM ±750 pts = 31 strikes × 2 types = 62 tokens max)

    Returns True on success, False on any error.
    """
    global _token_by_strike, _info_by_token, _nearest_expiry, _loaded

    try:
        headers = {
            "Authorization": f"token {api_key}:{access_token}",
            "X-Kite-Version": "3",
        }
        async with httpx.AsyncClient(timeout=20, verify=certifi.where()) as client:
            resp = await client.get(INSTRUMENTS_URL, headers=headers)

        if resp.status_code in (401, 403):
            logger.warning("NFO instruments: auth error — bad api_key / access_token")
            return False
        if not resp.is_success:
            logger.warning(f"NFO instruments: HTTP {resp.status_code}")
            return False

        today = date.today()
        reader = csv.DictReader(io.StringIO(resp.text))

        # ── Pass 1: collect all NIFTY index options (not BANKNIFTY etc.) ──────
        raw: List[dict] = []
        for row in reader:
            name  = (row.get("name") or "").strip().upper()
            itype = (row.get("instrument_type") or "").strip().upper()
            seg   = (row.get("segment") or "").strip().upper()

            if name != "NIFTY":
                continue
            if itype not in ("CE", "PE"):
                continue
            if "NFO" not in seg:
                continue

            expiry_str = (row.get("expiry") or "").strip()
            if not expiry_str:
                continue
            try:
                expiry = date.fromisoformat(expiry_str)
            except ValueError:
                continue
            if expiry < today:
                continue  # already expired

            try:
                strike = int(float(row.get("strike", 0)))
                token  = int(row.get("instrument_token", 0))
                if strike <= 0 or token <= 0:
                    continue
            except (ValueError, TypeError):
                continue

            raw.append({"expiry": expiry, "strike": strike, "type": itype, "token": token})

        if not raw:
            logger.warning("NFO instruments: no NIFTY options found in CSV")
            return False

        # ── Pass 2: pick nearest expiry ───────────────────────────────────────
        nearest = min(r["expiry"] for r in raw)

        # ── Pass 3: filter by expiry and strike range ─────────────────────────
        strike_min = atm_center - strike_width * 50
        strike_max = atm_center + strike_width * 50

        new_by_strike: Dict[Tuple[int, str], int] = {}
        new_info: Dict[int, dict] = {}

        for r in raw:
            if r["expiry"] != nearest:
                continue
            if not (strike_min <= r["strike"] <= strike_max):
                continue
            key = (r["strike"], r["type"])
            new_by_strike[key] = r["token"]
            new_info[r["token"]] = {
                "strike": r["strike"],
                "type":   r["type"],
                "expiry": r["expiry"],
            }

        if not new_info:
            logger.warning(
                f"NFO instruments: no tokens found for expiry {nearest} "
                f"in strike range {strike_min}–{strike_max}"
            )
            return False

        # Commit
        _token_by_strike = new_by_strike
        _info_by_token   = new_info
        _nearest_expiry  = nearest
        _loaded = True

        logger.info(
            f"✅ NFO instruments loaded: expiry={nearest}, "
            f"ATM-centre={atm_center}, "
            f"strikes {strike_min}…{strike_max}, "
            f"tokens={len(new_info)} (CE={sum(1 for k in new_by_strike if k[1]=='CE')} "
            f"PE={sum(1 for k in new_by_strike if k[1]=='PE')})"
        )
        return True

    except Exception as e:
        logger.warning(f"NFO instruments load error: {e}", exc_info=True)
        return False
