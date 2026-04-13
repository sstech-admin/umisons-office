"""
Upstox v3 WebSocket Stream Service
  1. Calls /v3/feed/market-data-feed/authorize to get pre-signed URL
  2. Connects to that URL via WebSocket (binary = ArrayBuffer)
  3. Decodes Protobuf messages using manual wire-format decoder
  4. Passes decoded feed to StrategyEngine
  5. Auto-reconnects on drop (up to MAX_RETRIES with exponential backoff)
"""
import asyncio
import json
import logging
import ssl
import struct
from typing import Optional
import certifi
import httpx
import websockets

logger = logging.getLogger(__name__)

# ── Minimal inline Protobuf decoder ────────────────────────────────────────────
# Protobuf wire types: 0=varint, 1=64-bit, 2=len-delimited, 5=32-bit
# LTPC: field1=ltp(double), field2=ltt(string), field3=ltq(int64), field4=cp(double)

def _read_varint(data: bytes, pos: int):
    result, shift = 0, 0
    while pos < len(data):
        b = data[pos]; pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80): break
        shift += 7
    return result, pos

def _decode_ltpc(data: bytes) -> dict:
    """Decode LTPC message: ltp=field1(double), cp=field4(double)"""
    out, pos = {"ltp": 0.0, "cp": 0.0}, 0
    while pos < len(data):
        tag_byte, pos = _read_varint(data, pos)
        field_num = tag_byte >> 3
        wire_type = tag_byte & 0x7
        if wire_type == 1:          # 64-bit double
            if pos + 8 > len(data): break
            val = struct.unpack_from('<d', data, pos)[0]; pos += 8
            if field_num == 1: out["ltp"] = val
            elif field_num == 4: out["cp"]  = val
        elif wire_type == 0:        # varint (ltt timestamp as varint, ltq)
            _, pos = _read_varint(data, pos)
        elif wire_type == 2:        # length-delimited (ltt string)
            ln, pos = _read_varint(data, pos); pos += ln
        elif wire_type == 5:
            pos += 4
        else:
            break
    return out

def _decode_market_ff(data: bytes) -> dict:
    """MarketFullFeed / IndexFullFeed: field1=LTPC"""
    out, pos = {}, 0
    while pos < len(data):
        tag_byte, pos = _read_varint(data, pos)
        field_num = tag_byte >> 3; wire_type = tag_byte & 0x7
        if wire_type == 2:
            ln, pos = _read_varint(data, pos)
            chunk = data[pos:pos+ln]; pos += ln
            if field_num == 1:
                out["ltpc"] = _decode_ltpc(chunk)
        elif wire_type == 1: pos += 8
        elif wire_type == 0: _, pos = _read_varint(data, pos)
        elif wire_type == 5: pos += 4
        else: break
    return out

def _decode_full_feed(data: bytes) -> dict:
    """FullFeed: field1=marketFF, field2=indexFF"""
    out, pos = {}, 0
    while pos < len(data):
        tag_byte, pos = _read_varint(data, pos)
        field_num = tag_byte >> 3; wire_type = tag_byte & 0x7
        if wire_type == 2:
            ln, pos = _read_varint(data, pos)
            chunk = data[pos:pos+ln]; pos += ln
            if field_num in (1, 2):
                key = "marketFF" if field_num == 1 else "indexFF"
                out[key] = _decode_market_ff(chunk)
        elif wire_type == 1: pos += 8
        elif wire_type == 0: _, pos = _read_varint(data, pos)
        elif wire_type == 5: pos += 4
        else: break
    return out

def _decode_feed(data: bytes) -> dict:
    """Feed: field1=FullFeed"""
    out, pos = {}, 0
    while pos < len(data):
        tag_byte, pos = _read_varint(data, pos)
        field_num = tag_byte >> 3; wire_type = tag_byte & 0x7
        if wire_type == 2:
            ln, pos = _read_varint(data, pos)
            chunk = data[pos:pos+ln]; pos += ln
            if field_num == 1:
                out["ff"] = _decode_full_feed(chunk)
        elif wire_type == 1: pos += 8
        elif wire_type == 0: _, pos = _read_varint(data, pos)
        elif wire_type == 5: pos += 4
        else: break
    return out

def _decode_feed_response(data: bytes) -> dict:
    """
    FeedResponse:
      field1=type(varint), field2=feeds(map<string,Feed>), field3=currentTs(repeated int64)
    Map field = repeated MapEntry { field1=key(string), field2=Feed }
    """
    feeds, pos = {}, 0
    while pos < len(data):
        tag_byte, pos = _read_varint(data, pos)
        field_num = tag_byte >> 3; wire_type = tag_byte & 0x7
        if wire_type == 2:
            ln, pos = _read_varint(data, pos)
            chunk = data[pos:pos+ln]; pos += ln
            if field_num == 2:
                # Decode MapEntry: field1=key(string), field2=Feed(message)
                key_str, feed_bytes = "", b""
                mp = 0
                while mp < len(chunk):
                    tb, mp = _read_varint(chunk, mp)
                    fn = tb >> 3; wt = tb & 0x7
                    if wt == 2:
                        sl, mp = _read_varint(chunk, mp)
                        seg = chunk[mp:mp+sl]; mp += sl
                        if fn == 1: key_str = seg.decode("utf-8", errors="ignore")
                        elif fn == 2: feed_bytes = seg
                    elif wt == 0: _, mp = _read_varint(chunk, mp)
                    elif wt == 1: mp += 8
                    elif wt == 5: mp += 4
                    else: break
                if key_str and feed_bytes:
                    feeds[key_str] = _decode_feed(feed_bytes)
        elif wire_type == 0: _, pos = _read_varint(data, pos)
        elif wire_type == 1: pos += 8
        elif wire_type == 5: pos += 4
        else: break
    return {"feeds": feeds}


# ── Upstox Stream Manager ─────────────────────────────────────────────────────

class UpstoxStreamManager:
    AUTHORIZE_URL  = "https://api.upstox.com/v3/feed/market-data-feed/authorize"
    MAX_RETRIES    = 8      # attempts before giving up entirely
    BASE_BACKOFF   = 2.0    # seconds (doubles each attempt, capped at 60s)
    MAX_BACKOFF    = 60.0

    def __init__(self):
        self.access_token: Optional[str] = None
        self.ws = None
        self._task: Optional[asyncio.Task] = None
        self._on_feeds  = None   # async callback(feeds: dict)
        self._on_status = None   # async callback(connected: bool, msg: str)
        self._on_temp_drop = None  # async callback(msg: str) — WS dropped, reconnecting
        self._stop_requested = False   # set True on explicit disconnect()

    def set_callbacks(self, on_feeds, on_status, on_temp_drop=None):
        self._on_feeds      = on_feeds
        self._on_status     = on_status
        self._on_temp_drop  = on_temp_drop

    # ── Public API ─────────────────────────────────────────────────────────────

    async def connect(self, access_token: str) -> tuple[bool, str]:
        """Authorize with Upstox and start WS loop with auto-reconnect."""
        self.access_token = access_token
        self._stop_requested = False

        # Verify token works by getting first WS URL
        ok, result = await self._authorize()
        if not ok:
            return False, result

        # Cancel any existing WS task
        if self._task and not self._task.done():
            self._task.cancel()

        self._task = asyncio.create_task(self._reconnect_loop(result))
        return True, "Connecting to live feed…"

    async def disconnect(self):
        """Explicit user-initiated disconnect — no reconnect, signals LAST CLOSE."""
        self._stop_requested = True
        if self._task and not self._task.done():
            self._task.cancel()
            self._task = None
        if self.ws:
            try:
                await self.ws.close()
            except Exception:
                pass
            self.ws = None
        if self._on_status:
            await self._on_status(False, "Disconnected")

    # ── Internal helpers ────────────────────────────────────────────────────────

    async def _authorize(self) -> tuple[bool, str]:
        """Get a fresh pre-signed WebSocket URL. Returns (success, url_or_error)."""
        if not self.access_token:
            return False, "No access token stored"
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                resp = await client.get(
                    self.AUTHORIZE_URL,
                    headers={
                        "Authorization": f"Bearer {self.access_token}",
                        "Accept": "application/json",
                    },
                )
            if resp.status_code == 401:
                return False, "Token expired (401) — please reconnect with a new access token"
            if resp.status_code == 403:
                return False, "API not subscribed (403) — enable Market Data Feed in Upstox app settings"
            if resp.status_code == 410:
                return False, "Endpoint discontinued (410) — contact Upstox support"
            if not resp.is_success:
                body = resp.json() if "application/json" in resp.headers.get("content-type","") else {}
                return False, f"Auth error {resp.status_code}: {body.get('message','')}"

            wss_url = resp.json().get("data", {}).get("authorized_redirect_uri")
            if not wss_url:
                return False, f"No WebSocket URL in response: {resp.text[:200]}"
            return True, wss_url

        except httpx.RequestError as e:
            return False, f"Network error reaching Upstox: {e}"

    async def _reconnect_loop(self, initial_wss_url: str):
        """
        Main loop: tries to maintain a live WebSocket connection.
        Reconnects automatically on drops until MAX_RETRIES is exhausted
        or until disconnect() is called.
        """
        wss_url = initial_wss_url
        attempt = 0

        while not self._stop_requested and attempt < self.MAX_RETRIES:
            try:
                await self._single_session(wss_url)
                # If _single_session returns normally (not exception), WS closed cleanly
                if self._stop_requested:
                    break
                logger.warning("Upstox WS closed cleanly — reconnecting…")

            except asyncio.CancelledError:
                logger.info("Upstox stream task cancelled — stopping")
                return

            except Exception as e:
                if self._stop_requested:
                    return
                logger.warning(f"Upstox WS error (attempt {attempt+1}/{self.MAX_RETRIES}): {e}")

            # Notify frontend that WS dropped but we're reconnecting (don't change live_mode)
            if not self._stop_requested:
                if self._on_temp_drop:
                    try:
                        await self._on_temp_drop(f"WS dropped — reconnecting (attempt {attempt+2})…")
                    except Exception:
                        pass

                attempt += 1
                if attempt >= self.MAX_RETRIES:
                    break

                backoff = min(self.BASE_BACKOFF * (2 ** (attempt - 1)), self.MAX_BACKOFF)
                logger.info(f"Reconnecting in {backoff:.0f}s…")
                await asyncio.sleep(backoff)

                # Re-authorize for a fresh WS URL (the pre-signed URL may have expired)
                ok, result = await self._authorize()
                if not ok:
                    logger.error(f"Re-authorize failed: {result}")
                    # If token is expired (401), give up immediately
                    if "401" in result or "expired" in result.lower():
                        break
                    continue
                wss_url = result

        # All retries exhausted or token expired — signal permanent disconnect
        if not self._stop_requested and self._on_status:
            msg = "Upstox connection lost — please reconnect manually"
            logger.error(msg)
            await self._on_status(False, msg)

    async def _single_session(self, wss_url: str):
        """
        Run one WebSocket session: subscribe and receive messages until the
        connection closes or an error occurs.
        """
        from services.nifty50 import INSTRUMENT_KEYS
        ssl_context = ssl.create_default_context(cafile=certifi.where())

        async with websockets.connect(
            wss_url,
            max_size=2**22,
            ssl=ssl_context,
            ping_interval=20,
            ping_timeout=30,
        ) as ws:
            self.ws = ws

            # Subscribe to all NIFTY 50 instruments in full mode
            await ws.send(json.dumps({
                "guid": "algo_backend",
                "method": "sub",
                "data": {
                    "mode": "full",
                    "instrumentKeys": INSTRUMENT_KEYS,
                },
            }))
            logger.info(f"Subscribed to {len(INSTRUMENT_KEYS)} instruments (mode=full)")

            # Notify connected
            if self._on_status:
                await self._on_status(True, f"Live feed active — {len(INSTRUMENT_KEYS)} instruments")

            # Message receive loop
            msgs_received = 0
            async for message in ws:
                if isinstance(message, bytes):
                    try:
                        decoded = _decode_feed_response(message)
                        feeds = decoded.get("feeds", {})
                        if feeds:
                            msgs_received += 1
                            if msgs_received == 1:
                                logger.info(f"First live tick received — keys: {list(feeds.keys())[:3]}…")
                            if self._on_feeds:
                                await self._on_feeds(feeds)
                        else:
                            logger.debug(f"Binary msg decoded but feeds empty (len={len(message)})")
                    except Exception as e:
                        logger.warning(f"Feed decode error: {e}")

                elif isinstance(message, str):
                    try:
                        data = json.loads(message)
                        if data.get("type") == "heartbeat":
                            pass  # ignore heartbeats silently
                        else:
                            logger.info(f"Upstox text msg: {message[:120]}")
                    except Exception:
                        logger.debug(f"Upstox non-JSON text: {message[:80]}")

        self.ws = None


upstox_stream = UpstoxStreamManager()
