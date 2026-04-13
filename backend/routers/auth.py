"""Zerodha KiteConnect auth routes — pure WebSocket, no REST polling."""
import asyncio
import logging

from fastapi import APIRouter, HTTPException

from models import ConnectRequest
from services.zerodha_stream import zerodha_stream
from services.strategy_engine import engine

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth", tags=["auth"])


async def _subscribe_option_feed(api_key: str, access_token: str, atm_center: int):
    """
    Background task: load NFO instruments CSV, then subscribe the option tokens
    to the live Zerodha WebSocket so LTPs start flowing immediately.

    Called with create_task() right after the WebSocket connects so it runs
    concurrently — the main connect endpoint returns without waiting.
    Retries up to 3 times with backoff if load fails.
    """
    import services.nfo_instruments as _nfo

    ok = False
    for attempt in range(3):
        # On retry, use latest NIFTY price for ATM center
        if attempt > 0:
            wait = 5 * attempt
            logger.info(f"NFO instruments retry {attempt+1}/3 in {wait}s...")
            await asyncio.sleep(wait)
            fresh_atm = round(engine.nifty / 50) * 50
            if 15000 <= fresh_atm <= 35000:
                atm_center = fresh_atm

        ok = await _nfo.load_nfo_instruments(
            api_key=api_key,
            access_token=access_token,
            atm_center=atm_center,
            strike_width=20,   # ATM ±1000 pts → wider range for safety
        )
        if ok:
            break

    if not ok:
        logger.warning("NFO instruments load failed after 3 attempts — option prices will use REST fallback")
        await engine.broadcast_log(
            "⚠ NFO instruments failed to load — option entries may not work. "
            "Try disconnecting and reconnecting Zerodha.", "warn"
        )
        return

    tokens = _nfo.get_all_tokens()
    if tokens:
        await zerodha_stream.subscribe_tokens(tokens, "ltp")
        logger.info(f"Subscribed {len(tokens)} NIFTY option tokens to Zerodha WS")
        await engine.broadcast_log(
            f"📡 Option feed active — {len(tokens)} NIFTY option tokens "
            f"(expiry {_nfo.get_nearest_expiry()})",
            "info",
        )
    else:
        logger.warning("No option tokens to subscribe after NFO load")


@router.post("/connect")
async def connect_zerodha(req: ConnectRequest):
    """Open Zerodha WebSocket connection. All data comes through the WS stream."""

    async def on_feeds(feeds: dict):
        await engine.on_zerodha_tick(feeds)

    async def on_status(connected: bool, msg: str):
        """
        Permanent connect (connected=True) or permanent failure (connected=False).
        Temporary drops are handled by on_temp_drop and do NOT change live_mode.
        """
        engine.set_live_mode(connected)
        await engine.broadcast_log(msg, "buy" if connected else "warn")

    async def on_temp_drop(msg: str):
        """
        WS dropped but reconnecting — keep live_mode=True so the UI stays
        in ws_open state rather than flipping to last_close on every blip.
        """
        await engine.broadcast_log(f"⚠ {msg}", "warn")

    zerodha_stream.set_callbacks(on_feeds, on_status, on_temp_drop)
    success, message = await zerodha_stream.connect(req.api_key, req.access_token)

    if not success:
        raise HTTPException(status_code=400, detail=message)

    # Store credentials so the engine can fetch NFO option prices via REST fallback
    engine.set_credentials(req.api_key, req.access_token)

    # Mark engine as live; periodic broadcast loop starts inside set_live_mode(True)
    engine.set_live_mode(True)

    # ── Background: load NFO option tokens and subscribe them to the WS ────
    # This takes a few seconds (network call to download instruments CSV).
    # We run it asynchronously so the connect response is instant.
    # Use a sensible ATM center — engine.nifty may still be stale at startup
    atm_center = round(engine.nifty / 50) * 50
    if atm_center < 15000 or atm_center > 35000:
        atm_center = 24000  # safe default for NIFTY
    asyncio.create_task(
        _subscribe_option_feed(req.api_key, req.access_token, atm_center)
    )

    return {"status": "connecting", "message": message}


@router.post("/disconnect")
async def disconnect_zerodha():
    await zerodha_stream.disconnect()
    engine.set_live_mode(False)
    return {"status": "disconnected"}
