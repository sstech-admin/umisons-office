"""
Zerodha KiteTicker WebSocket Stream Service

1. Connects to wss://ws.kite.trade?api_key={api_key}&access_token={access_token}
2. Subscribes to all NIFTY 50 stocks + NIFTY index + India VIX in "full" mode
3. Decodes Zerodha binary compact format (big-endian, prices ÷ 100)
4. Passes decoded ticks to StrategyEngine as {token: {"ltp", "prev_close", ...}}
5. Auto-reconnects on drop (up to MAX_RETRIES with exponential backoff)

Zerodha binary packet structure:
  [0:2]  number of packets (uint16 big-endian)
  For each packet:
    [0:2]  packet byte-length (uint16 big-endian)
    [2:..]  packet data (length from above)

  Packet data by length:
    8 bytes  → LTP only:   token(4) + ltp(4)
   28 bytes  → Index:      token(4) + ltp(4) + high(4) + low(4) + open(4) + prev_close(4) + ...
   44 bytes  → Equity quote: token(4) + ltp(4) + last_qty(4) + avg_price(4) + vol(4)
                              + buy_qty(4) + sell_qty(4) + open(4) + high(4) + low(4) + close(4)
  184 bytes  → Equity full:  same as 44 bytes + OI fields + market depth

  All prices are raw int32 / 100.0 → float in INR
"""
import asyncio
import json
import logging
import ssl
import struct
from typing import Optional

import certifi
import websockets

logger = logging.getLogger(__name__)

WS_BASE_URL = "wss://ws.kite.trade"

# ── Binary packet decoder ──────────────────────────────────────────────────────

def _decode_index_packet(data: bytes) -> dict:
    """
    28-byte NSE index packet (NIFTY 50, INDIA VIX, etc.):
      [0:4]   instrument_token
      [4:8]   last_price  (÷100)
      [8:12]  high        (÷100)
      [12:16] low         (÷100)
      [16:20] open        (÷100)
      [20:24] prev_close  (÷100)
      [24:28] last_trade_time / exchange_timestamp
    """
    if len(data) < 28:
        return {}
    token     = struct.unpack_from('>I', data, 0)[0]
    ltp       = struct.unpack_from('>I', data, 4)[0] / 100.0
    high      = struct.unpack_from('>I', data, 8)[0] / 100.0
    low       = struct.unpack_from('>I', data, 12)[0] / 100.0
    open_     = struct.unpack_from('>I', data, 16)[0] / 100.0
    prev_close = struct.unpack_from('>I', data, 20)[0] / 100.0
    return {
        "token": token, "ltp": ltp, "high": high,
        "low": low, "open": open_, "prev_close": prev_close,
    }


def _decode_equity_packet(data: bytes) -> dict:
    """
    44-byte equity (quote mode) or 184-byte equity (full mode):
      [0:4]   instrument_token
      [4:8]   last_price   (÷100)
      [8:12]  last_quantity
      [12:16] average_price (÷100)
      [16:20] volume
      [20:24] buy_quantity
      [24:28] sell_quantity
      [28:32] open         (÷100)
      [32:36] high         (÷100)
      [36:40] low          (÷100)
      [40:44] close/prev_close (÷100)
      (full mode continues with OI + depth from byte 44 onwards)
    """
    if len(data) < 44:
        return {}
    token      = struct.unpack_from('>I', data, 0)[0]
    ltp        = struct.unpack_from('>I', data, 4)[0] / 100.0
    last_qty   = struct.unpack_from('>I', data, 8)[0]
    avg_price  = struct.unpack_from('>I', data, 12)[0] / 100.0
    volume     = struct.unpack_from('>I', data, 16)[0]
    buy_qty    = struct.unpack_from('>I', data, 20)[0]
    sell_qty   = struct.unpack_from('>I', data, 24)[0]
    open_      = struct.unpack_from('>I', data, 28)[0] / 100.0
    high       = struct.unpack_from('>I', data, 32)[0] / 100.0
    low        = struct.unpack_from('>I', data, 36)[0] / 100.0
    prev_close = struct.unpack_from('>I', data, 40)[0] / 100.0
    return {
        "token": token, "ltp": ltp, "high": high,
        "low": low, "open": open_, "prev_close": prev_close,
        "volume": volume, "buy_qty": buy_qty, "sell_qty": sell_qty,
    }


def _decode_ltp_packet(data: bytes) -> dict:
    """8-byte LTP-only packet: token(4) + ltp(4)."""
    if len(data) < 8:
        return {}
    token = struct.unpack_from('>I', data, 0)[0]
    ltp   = struct.unpack_from('>I', data, 4)[0] / 100.0
    return {"token": token, "ltp": ltp, "prev_close": 0.0}


_INDEX_TOKENS = {256265, 264969}   # NIFTY 50, INDIA VIX — known Zerodha index tokens

def decode_binary_message(data: bytes) -> dict:
    """
    Decode a Zerodha WebSocket binary message.
    Returns {token: tick_dict, ...} for all valid packets.

    Packet sizes:
      8   — LTP-only (any instrument in ltp mode)
     28   — Index quote (NIFTY 50, VIX, etc.)
     32   — Index quote (some Zerodha API versions add 4 extra bytes)
     44   — Equity quote
    184   — Equity full
    """
    if len(data) < 2:
        return {}

    num_packets = struct.unpack_from('>H', data, 0)[0]
    result = {}
    pos = 2

    for _ in range(num_packets):
        if pos + 2 > len(data):
            break
        pkt_len = struct.unpack_from('>H', data, pos)[0]
        pos += 2
        if pos + pkt_len > len(data):
            break

        pkt_data = data[pos: pos + pkt_len]
        pos += pkt_len

        try:
            if pkt_len == 8:
                tick = _decode_ltp_packet(pkt_data)
            elif pkt_len == 28:
                tick = _decode_index_packet(pkt_data)
            elif pkt_len == 32:
                # Some Zerodha versions send 32-byte index packets (28 + 4 extra bytes).
                # Decode the first 28 bytes exactly like a normal index packet.
                tick = _decode_index_packet(pkt_data[:28])
            elif pkt_len in (44, 184):
                tick = _decode_equity_packet(pkt_data)
            else:
                # Unknown size — try to decode token + LTP for diagnostics
                if pkt_len >= 8:
                    try:
                        unknown_token = struct.unpack_from('>I', pkt_data, 0)[0]
                        unknown_ltp   = struct.unpack_from('>I', pkt_data, 4)[0] / 100.0
                        is_index = unknown_token in _INDEX_TOKENS
                        logger.warning(
                            f"Unknown packet len={pkt_len} token={unknown_token}"
                            f"{'(INDEX!)' if is_index else ''} ltp=₹{unknown_ltp:.2f}"
                        )
                        # If this looks like a valid index token and LTP, keep it
                        if is_index and unknown_ltp > 0:
                            tick = _decode_index_packet(pkt_data[:min(pkt_len, 28)])
                            if tick and tick.get("ltp", 0) > 0:
                                result[tick["token"]] = tick
                    except Exception:
                        pass
                else:
                    logger.debug(f"Skipping short unknown packet length {pkt_len}")
                continue

            if tick and tick.get("token") and tick.get("ltp", 0) > 0:
                result[tick["token"]] = tick
        except Exception as e:
            logger.debug(f"Packet decode error (len={pkt_len}): {e}")

    return result


# ── Zerodha Stream Manager ─────────────────────────────────────────────────────

class ZerodhaStreamManager:
    MAX_RETRIES  = 8
    BASE_BACKOFF = 2.0    # seconds (doubles each attempt, capped at MAX_BACKOFF)
    MAX_BACKOFF  = 60.0

    def __init__(self):
        self.api_key: Optional[str] = None
        self.access_token: Optional[str] = None
        self.ws = None
        self._task: Optional[asyncio.Task] = None
        self._on_feeds     = None   # async callback(feeds: dict[int, dict])
        self._on_status    = None   # async callback(connected: bool, msg: str)
        self._on_temp_drop = None   # async callback(msg: str)
        self._stop_requested = False

    def set_callbacks(self, on_feeds, on_status, on_temp_drop=None):
        self._on_feeds     = on_feeds
        self._on_status    = on_status
        self._on_temp_drop = on_temp_drop

    # ── Public API ──────────────────────────────────────────────────────────────

    async def connect(self, api_key: str, access_token: str) -> tuple[bool, str]:
        """Start WebSocket connection with auto-reconnect."""
        self.api_key      = api_key
        self.access_token = access_token
        self._stop_requested = False

        # Cancel any existing task
        if self._task and not self._task.done():
            self._task.cancel()

        wss_url = self._build_url()
        self._task = asyncio.create_task(self._reconnect_loop(wss_url))
        return True, "Connecting to Zerodha live feed…"

    async def subscribe_tokens(self, tokens: list, mode: str = "ltp"):
        """
        Dynamically subscribe to additional instrument tokens on the live WebSocket.
        Called after an option position is opened to receive real-time LTP updates.

        mode: "ltp"   — 8-byte LTP-only packets (efficient for options)
              "quote" — 44-byte quote packets
              "full"  — 184-byte full market depth
        """
        if not self.ws:
            logger.debug("subscribe_tokens: WS not connected, skipping")
            return
        try:
            await self.ws.send(json.dumps({"a": "subscribe", "v": tokens}))
            await self.ws.send(json.dumps({"a": "mode", "v": [mode, tokens]}))
            logger.info(f"Subscribed to {len(tokens)} option token(s) in {mode} mode: {tokens}")
        except Exception as e:
            logger.warning(f"subscribe_tokens failed: {e}")

    async def disconnect(self):
        """Explicit user disconnect — no reconnect."""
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
            await self._on_status(False, "Disconnected from Zerodha")

    # ── Internal helpers ────────────────────────────────────────────────────────

    def _build_url(self) -> str:
        return f"{WS_BASE_URL}?api_key={self.api_key}&access_token={self.access_token}"

    async def _reconnect_loop(self, wss_url: str):
        """Main loop: maintain WS connection, reconnect on drops."""
        attempt = 0

        while not self._stop_requested and attempt < self.MAX_RETRIES:
            try:
                await self._single_session(wss_url)
                if self._stop_requested:
                    break
                logger.warning("Zerodha WS closed cleanly — reconnecting…")

            except asyncio.CancelledError:
                logger.info("Zerodha stream task cancelled — stopping")
                return

            except Exception as e:
                if self._stop_requested:
                    return

                err_str = str(e)
                # 401/403 = auth failure — retrying won't help, fail immediately
                if "403" in err_str or "401" in err_str:
                    msg = (
                        "Zerodha rejected credentials (HTTP 403) — "
                        "check your API key and access token are valid"
                    )
                    logger.error(msg)
                    if self._on_status:
                        await self._on_status(False, msg)
                    return

                logger.warning(f"Zerodha WS error (attempt {attempt+1}/{self.MAX_RETRIES}): {e}")

            # Notify frontend of temporary drop (don't change live_mode)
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

                # Rebuild URL (access_token doesn't expire intra-day for Zerodha)
                wss_url = self._build_url()

        # All retries exhausted — signal permanent failure
        if not self._stop_requested and self._on_status:
            msg = "Zerodha connection lost — please reconnect manually"
            logger.error(msg)
            await self._on_status(False, msg)

    async def _single_session(self, wss_url: str):
        """Run one WebSocket session until close or error."""
        from services.nifty50 import ALL_TOKENS, NIFTY_INDEX_TOKEN, INDIA_VIX_TOKEN

        ssl_ctx = ssl.create_default_context(cafile=certifi.where())
        async with websockets.connect(
            wss_url,
            ssl=ssl_ctx,
            max_size=2**22,
            ping_interval=20,
            ping_timeout=30,
        ) as ws:
            self.ws = ws

            # Subscribe to all tokens
            await ws.send(json.dumps({
                "a": "subscribe",
                "v": ALL_TOKENS,
            }))
            # Set mode to "full" for all tokens
            await ws.send(json.dumps({
                "a": "mode",
                "v": ["full", ALL_TOKENS],
            }))
            logger.info(f"Subscribed to {len(ALL_TOKENS)} instruments in full mode")

            # Notify connected
            if self._on_status:
                await self._on_status(True, f"Zerodha live feed active — {len(ALL_TOKENS)} instruments")

            msgs_received = 0
            async for message in ws:
                if isinstance(message, bytes):
                    try:
                        feeds = decode_binary_message(message)
                        if feeds:
                            msgs_received += 1
                            if msgs_received <= 3:
                                has_nifty = NIFTY_INDEX_TOKEN in feeds
                                has_vix   = INDIA_VIX_TOKEN   in feeds
                                tokens_preview = list(feeds.keys())[:6]
                                nifty_ltp = feeds.get(NIFTY_INDEX_TOKEN, {}).get("ltp", "N/A")
                                logger.info(
                                    f"Tick #{msgs_received}: {len(feeds)} instruments | "
                                    f"NIFTY({NIFTY_INDEX_TOKEN})={'✅' if has_nifty else '❌'} "
                                    f"ltp={nifty_ltp} | "
                                    f"VIX({'✅' if has_vix else '❌'}) | "
                                    f"sample_tokens={tokens_preview}"
                                )
                            if self._on_feeds:
                                await self._on_feeds(feeds)
                        else:
                            logger.debug(f"Binary msg decoded but feeds empty (len={len(message)})")
                    except Exception as e:
                        logger.warning(f"Feed decode error: {e}")

                elif isinstance(message, str):
                    try:
                        data = json.loads(message)
                        msg_type = data.get("type", "")
                        if msg_type in ("heartbeat", "ping"):
                            pass  # ignore silently
                        elif msg_type == "error":
                            logger.error(f"Zerodha WS error msg: {data}")
                        else:
                            logger.info(f"Zerodha text msg: {message[:120]}")
                    except Exception:
                        logger.debug(f"Zerodha non-JSON text: {message[:80]}")

        self.ws = None


zerodha_stream = ZerodhaStreamManager()
