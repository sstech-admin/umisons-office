"""
Strategy Engine — Volume-Flow NIFTY 50 Options Strategy

High-conviction, low-frequency: 2-3 trades/day with wider targets.
Uses aggregate volume flow + buy/sell pressure across all 50 NIFTY stocks.

Entry: Volume Flow Score ≥±30, ≥12 stocks surging, buy/sell pressure ≥55%
       + EMA Trend + VIX + Top-10 Leaders confirmation
Exit:  Partial TP (10%) → Trailing SL (8%→4%) → Full TP (20%)
       → SL (10%) → Max Hold (30min) → Volume Reversal → VIX Breach
"""
import asyncio
import logging
import random
import time
from datetime import datetime
from typing import Optional, Dict
from collections import deque

from services.nifty50 import NIFTY50, SYM_TO_WT, TOKEN_TO_SYM, NIFTY_INDEX_TOKEN, INDIA_VIX_TOKEN, TOP10_SYMS
from services.market_state_store import save_market_state, load_market_state
from services.option_ltp import fetch_nifty_option_ltp         # REST fallback only
import services.nfo_instruments as _nfo                        # WebSocket-based option prices
from models import (
    Trade, TradeType, TradeStatus, StrategyConfig,
    OpenPosition, MarketSnapshot, AlgoState
)
from services.zerodha_charges import calculate_charges, estimate_charges_for_open

logger = logging.getLogger(__name__)


class StrategyEngine:
    # How often (seconds) to write state to disk while live feed is active
    _SAVE_INTERVAL: float = 30.0
    # How often (seconds) to push state to frontend WebSocket clients
    _BROADCAST_INTERVAL: float = 0.5   # 500 ms → 2 UI refreshes per second
    # NIFTY 50 lot size (NSE-mandated, updated Feb 2025: 75 → 65)
    LOT_SIZE: int = 65

    def __init__(self):
        self.config = StrategyConfig()
        self.running = False
        self._trade_counter = 0

        # ── Try to restore last saved market state ────────────────────────────
        saved = load_market_state()
        if saved:
            self.nifty       = saved.get("nifty",      22450.75)
            self.nifty_open  = saved.get("nifty_open", self.nifty)
            self.nifty_high  = saved.get("nifty_high", self.nifty)
            self.nifty_low   = saved.get("nifty_low",  self.nifty)
            self.vix         = saved.get("vix",        13.45)
            self.wtd_adv_pct = saved.get("wtd_adv_pct", 50.0)
            self.raw_adv     = saved.get("raw_adv",    0)
            self.raw_dec     = saved.get("raw_dec",    0)
            self.raw_flat    = saved.get("raw_flat",   0)
            self.last_saved_at: Optional[str] = saved.get("saved_at")

            # Restore per-stock prices (fall back to random for any missing symbol)
            _fallback = {s["sym"]: 500 + random.random() * 4500 for s in NIFTY50}
            sp = saved.get("stock_prices", {})
            self.stock_prices: Dict[str, float] = {
                s["sym"]: sp.get(s["sym"], _fallback[s["sym"]]) for s in NIFTY50
            }
            sp2 = saved.get("stock_prev", sp)
            self.stock_prev: Dict[str, float] = {
                s["sym"]: sp2.get(s["sym"], self.stock_prices[s["sym"]]) for s in NIFTY50
            }
            sd = saved.get("stock_dir", {})
            self.stock_dir: Dict[str, str] = {
                s["sym"]: sd.get(s["sym"], "flat") for s in NIFTY50
            }

            ph = saved.get("price_history", [])
            vh = saved.get("vol_history",   [])
            self.price_history: deque = deque(ph, maxlen=120)
            self.vol_history:   deque = deque(vh, maxlen=120)

            # Volume tracking (always start fresh — volume is intraday only)
            self.stock_volume: Dict[str, int] = {s["sym"]: 0 for s in NIFTY50}
            self._stock_vol_prev: Dict[str, int] = {s["sym"]: 0 for s in NIFTY50}
            self._vol_snapshot_time: float = 0.0
            self.stock_buy_qty: Dict[str, int] = {s["sym"]: 0 for s in NIFTY50}
            self.stock_sell_qty: Dict[str, int] = {s["sym"]: 0 for s in NIFTY50}
            # Volume surge tracking for strategy
            self._vol_surge_history: deque = deque(maxlen=20)  # last 20 snapshots of aggregate volume delta
            self._buy_pressure_history: deque = deque(maxlen=20)

            # Mark that we already have real data so simulation won't overwrite it
            self._had_live_data: bool = True
            self._stock_prev_initialized: bool = True
            self._day_open: Dict[str, float] = {}
            logger.info(f"Restored market state from {self.last_saved_at}")
        else:
            # No saved state — use hardcoded defaults
            self.nifty: float      = 22450.75
            self.nifty_open: float = 22450.75
            self.nifty_high: float = 22450.75
            self.nifty_low: float  = 22450.75
            self.vix: float        = 13.45
            self.wtd_adv_pct: float = 50.0
            self.raw_adv: int = 0
            self.raw_dec: int = 0
            self.raw_flat: int = 0
            self.last_saved_at: Optional[str] = None

            self.stock_prices: Dict[str, float] = {
                s["sym"]: 500 + random.random() * 4500 for s in NIFTY50
            }
            self.stock_prev: Dict[str, float] = dict(self.stock_prices)
            self.stock_dir: Dict[str, str] = {s["sym"]: "flat" for s in NIFTY50}
            # Per-stock cumulative volume from exchange (updated on every tick)
            self.stock_volume: Dict[str, int] = {s["sym"]: 0 for s in NIFTY50}
            # Per-stock volume snapshot taken every ~30 seconds to compute volume delta
            self._stock_vol_prev: Dict[str, int] = {s["sym"]: 0 for s in NIFTY50}
            self._vol_snapshot_time: float = 0.0
            # Buy/sell pressure from Zerodha (cumulative buy_qty vs sell_qty)
            self.stock_buy_qty: Dict[str, int] = {s["sym"]: 0 for s in NIFTY50}
            self.stock_sell_qty: Dict[str, int] = {s["sym"]: 0 for s in NIFTY50}
            # Volume surge tracking for strategy
            self._vol_surge_history: deque = deque(maxlen=20)
            self._buy_pressure_history: deque = deque(maxlen=20)

            self.price_history: deque = deque(maxlen=120)
            self.vol_history:   deque = deque(maxlen=120)
            self._had_live_data: bool = False
            # No real prices yet — stock_prev is random; first real data must not use it
            self._stock_prev_initialized: bool = False
            # Day-open baselines (populated from Zerodha prev_close on first live tick)
            self._day_open: Dict[str, float] = {}

        self.live_mode: bool = False  # True when Zerodha WS is connected

        # Source tag shown in frontend: "live" | "ws_open" | "last_close" | "none"
        #   "live"      — WS connected AND ticks flowing (market open)
        #   "ws_open"   — WS connected but no ticks yet (market closed / pre-open)
        #   "last_close"— WS disconnected; showing last persisted data
        #   "none"      — never received any data
        self.data_source: str = "none"

        # (vol_spike removed — replaced by top-10 leaders signal)

        # Live mode helper flags
        self._live_first_tick: bool = True
        self._last_tick_ts: Optional[float] = None  # monotonic time of last received tick
        self._last_save_time: float = 0.0           # monotonic time of last disk write
        self._periodic_broadcast_task: Optional[asyncio.Task] = None  # fixed-rate UI push

        # Positions & trades
        self.open_ce: Optional[OpenPosition] = None
        self.open_pe: Optional[OpenPosition] = None
        self.trades: list[Trade] = []
        self.total_pnl: float = 0.0

        # Zerodha credentials (set when user connects via ZerodhaModal)
        self._api_key: str = ""
        self._access_token: str = ""

        # NFO instrument token for currently-open positions
        # (used to route incoming WebSocket ticks to the right position)
        self._option_tokens: Dict[str, int] = {}  # "CE" → token, "PE" → token

        # Live option LTP cache — populated from WebSocket ticks for all
        # subscribed NFO tokens.  token → latest LTP received via WebSocket.
        # This is the primary price source for entries; REST is fallback only.
        self._option_ltp_cache: Dict[int, float] = {}

        # ── Trade-management state ─────────────────────────────────────────
        # Trailing SL tracking (per position)
        self._ce_trail_active: bool  = False
        self._ce_max_ltp:      float = 0.0
        self._pe_trail_active: bool  = False
        self._pe_max_ltp:      float = 0.0

        # Partial booking flags (reset when position opens)
        self._ce_partial_booked: bool = False
        self._pe_partial_booked: bool = False

        # Entry timestamps for max-hold-time enforcement (monotonic)
        self._ce_entry_time: Optional[float] = None
        self._pe_entry_time: Optional[float] = None

        # Signal reversal confirmation — must see reversal for N consecutive ticks
        # before exiting. Prevents premature exit on momentary flips.
        self._ce_rev_count: int = 0    # consecutive ticks where top10 flipped bear
        self._pe_rev_count: int = 0    # consecutive ticks where top10 flipped bull
        self._REV_CONFIRM_TICKS: int = 6   # need 6 consecutive ticks (~3 seconds)

        # Debug logging — periodic volume signal snapshot
        self._last_signal_log: float = 0.0
        # Cached volume signals (computed once per tick, reused everywhere)
        self._cached_vol_signals: dict = {
            "buy_pressure": 50.0, "stocks_up": 0, "stocks_down": 0,
            "weighted_up_pct": 0, "weighted_down_pct": 0,
            "net_flow_score": 0, "has_volume_data": False,
        }

        # ── Momentum quality: high-frequency flow tick buffer ──────────
        # Stores last 10 flow_score readings (every tick, not just NIFTY updates)
        # Used to compute: rising trend, smoothed average, sustained threshold
        self._flow_tick_buffer: deque = deque(maxlen=10)
        # Time-based flow history for 30-second slope calculation
        # Stores (monotonic_time, flow_score) — keeps ~60 seconds of data
        self._flow_time_history: deque = deque(maxlen=240)
        self._flow_above_threshold_count: int = 0   # consecutive ticks flow ≥ +20
        self._flow_below_threshold_count: int = 0   # consecutive ticks flow ≤ -20
        # Spike trap detection: when flow jumps >5 pts in a single tick,
        # wait 4 ticks for it to stabilize before allowing entry
        self._spike_cooldown_ticks: int = 0          # countdown: 0 = no spike active

        # Re-entry state (per direction per day)
        # Set True after SL hit; cleared after re-entry used or day reset
        self._ce_reentry_available: bool = False
        self._pe_reentry_available: bool = False
        self._ce_reentry_used:      bool = False
        self._pe_reentry_used:      bool = False
        # Monotonic timestamp when re-entry cooldown started
        self._last_ce_sl_time: Optional[float] = None
        self._last_pe_sl_time: Optional[float] = None

        # Cooldown: monotonic timestamp of last CE/PE exit
        self._last_ce_exit_time: Optional[float] = None
        self._last_pe_exit_time: Optional[float] = None

        # Post-profit safety: track whether last exit was profitable
        # and the flow score at entry, to prevent chasing exhausted moves
        self._ce_last_exit_profitable: bool  = False
        self._pe_last_exit_profitable: bool  = False
        self._ce_entry_flow: float = 0.0   # flow score when CE was entered
        self._pe_entry_flow: float = 0.0   # flow score when PE was entered

        # Daily trade count (refreshed when trading date changes)
        self._trade_date:  str = ""   # "YYYY-MM-DD"
        self._ce_day_count: int = 0
        self._pe_day_count: int = 0

        # Throttle for "price not available" warnings (avoid log spam)
        self._last_price_warn: Dict[str, float] = {}  # "CE"/"PE" → monotonic time
        _PRICE_WARN_INTERVAL: float = 60.0  # only warn once per 60s per direction

        # Callbacks
        self._on_update = None   # async callback(snapshot, algo_state, trades)
        self._on_log    = None   # async callback(msg, level)

    # ──────────────────────────────────────────────────
    # PUBLIC API
    # ──────────────────────────────────────────────────

    def set_callbacks(self, on_update, on_log):
        self._on_update = on_update
        self._on_log    = on_log

    def update_config(self, cfg: StrategyConfig):
        self.config = cfg

    def set_credentials(self, api_key: str, access_token: str):
        """Store Zerodha credentials for use in REST option-price calls."""
        self._api_key     = api_key or ""
        self._access_token = access_token or ""
        logger.info("Zerodha credentials stored in strategy engine")

    def start(self):
        self.running = True

    def stop(self):
        self.running = False
        # Close open positions at market
        if self.open_ce:
            pnl = (self.open_ce.ltp - self.open_ce.entry) * self.LOT_SIZE
            asyncio.create_task(self._close_trade(self.open_ce, pnl, "Manual Stop"))
            self.open_ce = None
        if self.open_pe:
            pnl = (self.open_pe.ltp - self.open_pe.entry) * self.LOT_SIZE
            asyncio.create_task(self._close_trade(self.open_pe, pnl, "Manual Stop"))
            self.open_pe = None

    def set_live_mode(self, live: bool):
        """
        Switch between live Zerodha feed and disconnected state.

        live=True  — user has connected Zerodha (or WS reconnected).
                     Resets per-session tick flags; LTP poll starts (if not already running).
        live=False — permanent disconnect (all retries exhausted OR explicit user disconnect).
                     Persists last prices to disk; cancels LTP poll; shows LAST CLOSE badge.
        """
        self.live_mode = live
        if live:
            # Reset per-session flags so first real tick sets correct baseline
            self._live_first_tick = True
            self._last_tick_ts = None
            # Clear day-open baselines — they'll be re-populated from Zerodha prev_close on first tick
            self._day_open = {}
            # If we have no prior real data, allow next batch to set a fresh prev baseline
            if not self._had_live_data:
                self._stock_prev_initialized = False
            # Start fixed-rate UI refresh loop (500 ms)
            self._start_periodic_broadcast()
        else:
            # Permanent disconnect — persist state and stop all tasks
            if self._had_live_data:
                from datetime import datetime as _dt
                self.last_saved_at = _dt.now().isoformat()
                save_market_state(self)
            # Cancel periodic broadcast
            if self._periodic_broadcast_task:
                self._periodic_broadcast_task.cancel()
                self._periodic_broadcast_task = None
            self._last_tick_ts = None
            self.data_source = "last_close" if self._had_live_data else "none"
            logger.info("Zerodha permanently disconnected — showing last close state")
        # Immediately push updated state to frontend
        asyncio.create_task(self._broadcast())

    def _start_periodic_broadcast(self):
        """Start the fixed-rate UI push loop (500 ms) if not already running."""
        if self._periodic_broadcast_task and not self._periodic_broadcast_task.done():
            return
        self._periodic_broadcast_task = asyncio.create_task(self._periodic_broadcast_loop())

    async def _periodic_broadcast_loop(self):
        """Push latest market state to frontend every 500 ms while live."""
        try:
            while self.live_mode:
                await asyncio.sleep(self._BROADCAST_INTERVAL)
                await self._broadcast()
        except asyncio.CancelledError:
            pass


    # ──────────────────────────────────────────────────
    # ZERODHA LIVE DATA HANDLER
    # ──────────────────────────────────────────────────

    async def on_zerodha_tick(self, feeds: dict):
        """
        Called by the Zerodha stream service with decoded tick data.

        feeds: {int_token: {"ltp": float, "prev_close": float,
                             "high": float, "low": float, "open": float}}
        """
        nifty_updated = False

        for token, tick in feeds.items():
            ltp        = tick.get("ltp", 0)
            prev_close = tick.get("prev_close", 0)   # previous session close (for day % change)
            if not ltp:
                continue

            if token == NIFTY_INDEX_TOKEN and 15000 < ltp < 35000:
                if self._live_first_tick:
                    # Seed OHLC from first real NIFTY tick
                    open_from_tick = tick.get("open") or ltp
                    self.nifty_open = open_from_tick
                    self.nifty_high = tick.get("high") or ltp
                    self.nifty_low  = tick.get("low")  or ltp
                    self.price_history.clear()
                    self._live_first_tick = False
                    logger.info(f"✅ First NIFTY index tick: ₹{ltp:.2f} (token={token})")
                self.nifty_high = max(self.nifty_high, ltp)
                self.nifty_low  = min(self.nifty_low,  ltp)
                self.nifty = ltp
                nifty_updated = True

            elif token == INDIA_VIX_TOKEN and 5 < ltp < 90:
                self.vix = ltp

            elif _nfo.is_option_token(token) and ltp > 0:
                # NIFTY option tick — update the shared LTP cache (WebSocket primary source)
                self._option_ltp_cache[token] = ltp

                # If this token matches an open position, update its live P&L
                if token == self._option_tokens.get("CE") and self.open_ce:
                    self.open_ce.ltp = ltp
                    self.open_ce.pnl = round((ltp - self.open_ce.entry) * self.LOT_SIZE, 2)
                elif token == self._option_tokens.get("PE") and self.open_pe:
                    self.open_pe.ltp = ltp
                    self.open_pe.pnl = round((ltp - self.open_pe.entry) * self.LOT_SIZE, 2)

            else:
                sym = TOKEN_TO_SYM.get(token)
                if sym and ltp > 0:
                    if not self._stock_prev_initialized:
                        self.stock_prev[sym] = prev_close if prev_close > 0 else ltp
                    elif prev_close > 0 and sym not in self._day_open:
                        self._day_open[sym] = prev_close
                        self.stock_prev[sym] = prev_close
                    else:
                        self.stock_prev[sym] = self._day_open.get(sym, self.stock_prices[sym])
                    self.stock_prices[sym] = ltp

                    # ── Volume data from Zerodha equity packets ──────────────
                    vol = tick.get("volume", 0)
                    if vol > 0:
                        self.stock_volume[sym] = vol
                    bq = tick.get("buy_qty", 0)
                    sq = tick.get("sell_qty", 0)
                    if bq > 0:
                        self.stock_buy_qty[sym] = bq
                    if sq > 0:
                        self.stock_sell_qty[sym] = sq

        # Mark that we have live data on ANY first tick (not just NIFTY)
        if not self._had_live_data and feeds:
            self._had_live_data = True
            tokens_list = list(feeds.keys())
            has_nifty = NIFTY_INDEX_TOKEN in feeds
            has_vix   = INDIA_VIX_TOKEN in feeds
            logger.info(
                f"✅ First live ticks: {len(feeds)} instruments, "
                f"NIFTY={has_nifty}, VIX={has_vix}, "
                f"sample tokens={tokens_list[:5]}"
            )

        if not self._stock_prev_initialized:
            self._stock_prev_initialized = True
        self._compute_breadth()

        # Compute volume signals once per tick — reused by chart, strategy, and snapshot
        self._cached_vol_signals = self._compute_volume_signals()

        # Feed high-frequency flow buffer (every tick, for momentum quality checks)
        flow_now = self._cached_vol_signals["net_flow_score"]
        prev_flow = self._flow_tick_buffer[-1] if self._flow_tick_buffer else flow_now
        self._flow_tick_buffer.append(flow_now)
        # Also record timestamped flow for 30-second slope calculation
        self._flow_time_history.append((time.monotonic(), flow_now))

        # Spike trap: detect sudden jump >5 pts in a single tick → start cooldown
        if abs(flow_now - prev_flow) > 5.0:
            self._spike_cooldown_ticks = 4  # wait 4 ticks (~2 sec) to stabilize
        elif self._spike_cooldown_ticks > 0:
            self._spike_cooldown_ticks -= 1

        # Track sustained threshold streaks
        if flow_now >= 20:
            self._flow_above_threshold_count += 1
        else:
            self._flow_above_threshold_count = 0
        if flow_now <= -20:
            self._flow_below_threshold_count += 1
        else:
            self._flow_below_threshold_count = 0

        # Only grow price_history when we get an actual NIFTY price update.
        if nifty_updated:
            self.price_history.append(self.nifty)
            self.vol_history.append(flow_now)

        # Record that data is actively flowing
        now = time.monotonic()
        self._last_tick_ts = now

        # Throttled disk save — persist every _SAVE_INTERVAL seconds
        if now - self._last_save_time >= self._SAVE_INTERVAL:
            self.last_saved_at = datetime.now().isoformat()
            save_market_state(self)
            self._last_save_time = now

        # Run strategy on every tick — NIFTY 50 stock movements drive the signal
        if self.running:
            await self._run_strategy()

    def _compute_breadth(self):
        """Recalculate weighted breadth from current vs previous prices."""
        wtd_adv, wtd_dec, wtd_flat = 0.0, 0.0, 0.0
        raw_adv = raw_dec = raw_flat = 0
        for s in NIFTY50:
            sym = s["sym"]
            diff = self.stock_prices[sym] - self.stock_prev[sym]
            thr = self.stock_prev[sym] * 0.0004
            if diff > thr:
                self.stock_dir[sym] = "up";   wtd_adv += s["wt"]; raw_adv += 1
            elif diff < -thr:
                self.stock_dir[sym] = "down"; wtd_dec += s["wt"]; raw_dec += 1
            else:
                self.stock_dir[sym] = "flat"; wtd_flat += s["wt"]; raw_flat += 1
        total = wtd_adv + wtd_dec + wtd_flat or 1
        self.wtd_adv_pct = (wtd_adv / total) * 100
        self.raw_adv, self.raw_dec, self.raw_flat = raw_adv, raw_dec, raw_flat

    def _estimate_volume_ratio(self) -> float:
        """Compute aggregate buy pressure ratio across all NIFTY 50 stocks."""
        total_buy = sum(self.stock_buy_qty.values())
        total_sell = sum(self.stock_sell_qty.values())
        total = total_buy + total_sell
        if total == 0:
            return 50.0
        return round((total_buy / total) * 100, 1)

    def _compute_volume_signals(self) -> dict:
        """
        Analyse volume flow across NIFTY 50 stocks.

        Two independent signals combined:
          1. Price direction weighted by index weight (which stocks are up vs down)
          2. Buy/sell order book pressure (buy_qty vs sell_qty from Zerodha)

        Returns a dict with:
          - buy_pressure: ratio of buy_qty / (buy_qty + sell_qty) as 0-100
          - stocks_up: count of stocks with price moving up
          - stocks_down: count of stocks with price moving down
          - weighted_up_pct: weight-% of stocks moving up
          - weighted_down_pct: weight-% of stocks moving down
          - net_flow_score: +100 (strong CE signal) to -100 (strong PE signal)
          - has_volume_data: whether we have real volume data from Zerodha
        """
        # ── Price direction across all 50 stocks (always available) ──────
        stocks_up = 0
        stocks_down = 0
        weighted_up = 0.0
        weighted_down = 0.0
        total_weight = 0.0

        for s in NIFTY50:
            sym = s["sym"]
            wt = s["wt"]
            total_weight += wt
            price_dir = self.stock_dir.get(sym, "flat")
            if price_dir == "up":
                stocks_up += 1
                weighted_up += wt
            elif price_dir == "down":
                stocks_down += 1
                weighted_down += wt

        weighted_up_pct = (weighted_up / total_weight * 100) if total_weight > 0 else 0
        weighted_down_pct = (weighted_down / total_weight * 100) if total_weight > 0 else 0

        # ── Buy/sell pressure from order book ────────────────────────────
        total_buy = sum(self.stock_buy_qty.values())
        total_sell = sum(self.stock_sell_qty.values())
        total_orders = total_buy + total_sell
        has_volume_data = total_orders > 0
        buy_pressure = (total_buy / total_orders * 100) if total_orders > 0 else 50.0

        # ── Net flow score: -100 to +100 ─────────────────────────────────
        # Primary: weight-adjusted price direction (which stocks are moving)
        flow_from_price = weighted_up_pct - weighted_down_pct  # -100 to +100

        if has_volume_data:
            # Secondary: buy/sell order book pressure
            flow_from_orders = (buy_pressure - 50.0) * 2  # -100 to +100
            net_flow_score = flow_from_price * 0.6 + flow_from_orders * 0.4
        else:
            # No volume data — rely purely on price direction + breadth
            net_flow_score = flow_from_price

        # ── Volume delta tracking (for logging/diagnostics) ──────────────
        now_mono = time.monotonic()
        if now_mono - self._vol_snapshot_time >= 10.0:
            self._stock_vol_prev = dict(self.stock_volume)
            self._vol_snapshot_time = now_mono
            self._buy_pressure_history.append(buy_pressure)

        return {
            "buy_pressure": round(buy_pressure, 1),
            "stocks_up": stocks_up,
            "stocks_down": stocks_down,
            "weighted_up_pct": round(weighted_up_pct, 1),
            "weighted_down_pct": round(weighted_down_pct, 1),
            "net_flow_score": round(net_flow_score, 1),
            "has_volume_data": has_volume_data,
        }

    # ──────────────────────────────────────────────────
    # TECHNICAL INDICATORS
    # ──────────────────────────────────────────────────

    def _compute_rsi(self, period: int = 14) -> float:
        """
        RSI(period) computed on NIFTY tick history.
        Returns 50.0 (neutral) if fewer than period+1 ticks are available.
        A reading > 50 indicates net bullish momentum; < 50 is bearish.
        """
        hist = list(self.price_history)
        if len(hist) < period + 1:
            return 50.0
        changes  = [hist[i] - hist[i - 1] for i in range(1, len(hist))]
        last_n   = changes[-period:]
        gains    = sum(c for c in last_n if c > 0)
        losses   = sum(-c for c in last_n if c < 0)
        avg_gain = gains  / period
        avg_loss = losses / period
        if avg_loss == 0:
            return 100.0 if avg_gain > 0 else 50.0
        rs = avg_gain / avg_loss
        return round(100.0 - (100.0 / (1.0 + rs)), 2)

    def _compute_vwap(self) -> float:
        """
        Session VWAP computed as the arithmetic mean of all NIFTY ticks since
        the first tick of the day (equal-weight since per-tick volume is unavailable
        from the index feed).  Falls back to nifty_open if no ticks yet.
        """
        hist = list(self.price_history)
        if not hist:
            return self.nifty_open if self.nifty_open > 0 else self.nifty
        return sum(hist) / len(hist)

    def _get_flow_30s_ago(self) -> float | None:
        """Look up flow score from ~30 seconds ago in the time history."""
        if not self._flow_time_history:
            return None
        now_mono = time.monotonic()
        target = now_mono - 30.0
        best = None
        for ts, flow in self._flow_time_history:
            # Find the reading closest to 30 seconds ago (between 25-35s)
            if ts <= target:
                best = flow
        return best

    def _flow_momentum_ok(self, direction: str) -> tuple:
        """
        5-layer momentum quality check for entry timing.
        Returns (ok: bool, reason: str) — ALL must pass for entry.

        1. RISING:    flow increasing over last 5 ticks (not peaking/decaying)
        2. SLOPE:     30-second trend — flow not declining over last 30 seconds
                      (short-term tick slope > 0.5 OR 30s-delta ≥ 0)
        3. SUSTAINED: flow above ±20 for ≥6 consecutive ticks (~3s)
        4. SPIKE:     no sudden >5pt jump in recent ticks — wait for stabilization
        5. SMOOTHED:  average of last 3 ticks must also be above ±20 threshold

        Checks 4+5 prevent entering on sudden spikes that reverse immediately.
        """
        buf = list(self._flow_tick_buffer)

        # Need at least 5 ticks of history to judge momentum
        if len(buf) < 5:
            return False, "warming up (need 5 flow ticks)"

        last5 = buf[-5:]
        last3 = buf[-3:]
        avg3 = sum(last3) / 3.0  # smoothed flow score

        # ── CHECK 4: Spike trap — recent sudden jump detected ────────────
        if self._spike_cooldown_ticks > 0:
            return False, (
                f"spike detected — stabilizing ({self._spike_cooldown_ticks} ticks left, "
                f"last5={[round(x,1) for x in last5]})"
            )

        # ── Compute slope: short-term (tick) + long-term (30 seconds) ────
        tick_slope = (last5[-1] - last5[0]) / (len(last5) - 1)
        flow_30s = self._get_flow_30s_ago()
        flow_now = last5[-1]
        long_delta = (flow_now - flow_30s) if flow_30s is not None else None

        if direction == "CE":
            # ── CHECK 5: Smoothed average must also pass threshold ────────
            if avg3 < 20:
                return False, (
                    f"smoothed flow too low ({direction}: avg3={avg3:.1f}, need ≥20, "
                    f"last3={[round(x,1) for x in last3]})"
                )

            # ── CHECK 1: RISING ──────────────────────────────────────────
            rising_count = sum(1 for i in range(1, len(last5)) if last5[i] >= last5[i - 1])
            is_rising = rising_count >= 3

            # ── CHECK 2: SLOPE (dual-window) ─────────────────────────────
            # Pass if EITHER: short-term tick slope > 0.5 (fast move)
            #              OR: 30-second delta ≥ 0 (not declining — slow/steady OK)
            short_ok = tick_slope > 0.5
            long_ok = long_delta is not None and long_delta >= 0
            slope_ok = short_ok or long_ok

            # ── CHECK 3: SUSTAINED ───────────────────────────────────────
            sustained = self._flow_above_threshold_count >= 6

        else:  # PE
            # ── CHECK 5: Smoothed average ────────────────────────────────
            if avg3 > -20:
                return False, (
                    f"smoothed flow too weak ({direction}: avg3={avg3:.1f}, need ≤-20, "
                    f"last3={[round(x,1) for x in last3]})"
                )

            rising_count = sum(1 for i in range(1, len(last5)) if last5[i] <= last5[i - 1])
            is_rising = rising_count >= 3

            short_ok = tick_slope < -0.5
            long_ok = long_delta is not None and long_delta <= 0
            slope_ok = short_ok or long_ok

            sustained = self._flow_below_threshold_count >= 6

        if not is_rising:
            return False, f"flow not rising ({direction}: last5={[round(x,1) for x in last5]})"
        if not slope_ok:
            long_str = f"{long_delta:+.1f}" if long_delta is not None else "n/a"
            return False, (
                f"flow slope weak ({direction}: tick={tick_slope:+.2f}/tick, "
                f"30s-delta={long_str}, need rising trend)"
            )
        if not sustained:
            count = self._flow_above_threshold_count if direction == "CE" else self._flow_below_threshold_count
            return False, f"not sustained ({direction}: {count}/6 ticks above threshold)"

        # Build info string showing which slope triggered
        slope_type = "fast" if (direction == "CE" and tick_slope > 0.5) or (direction == "PE" and tick_slope < -0.5) else "30s"
        long_str = f"{long_delta:+.1f}" if long_delta is not None else "n/a"

        return True, (
            f"momentum OK (rising={rising_count}/4, slope={slope_type}:"
            f"tick={tick_slope:+.2f}/30s={long_str}, avg3={avg3:.1f}, stable)"
        )

    def _tick_slope(self, n: int = 3) -> int:
        """
        Returns +1 if the last n NIFTY ticks are strictly ascending (momentum up),
        -1 if strictly descending (momentum down), 0 if mixed (avoid entry).
        Used to confirm that momentum is STILL running in the entry direction
        rather than stalling just as we enter.
        """
        hist = list(self.price_history)
        if len(hist) < n + 1:
            return 0
        window = hist[-(n + 1):]
        if all(window[i] < window[i + 1] for i in range(n)):
            return 1
        if all(window[i] > window[i + 1] for i in range(n)):
            return -1
        return 0

    def _in_power_hours(self, cfg, total_minutes: int) -> bool:
        """
        True if current time is inside one of the two high-momentum trading windows:
          Morning  : trade_start → morning_end   (default 9:20 – 10:45)
          Afternoon: afternoon_start → cutoff     (default 13:45 – 14:30)
        When use_power_hours is False, always returns True (old behaviour).
        """
        if not cfg.use_power_hours:
            return True
        start_mins     = cfg.trade_start_hour     * 60 + cfg.trade_start_min
        morning_end    = cfg.morning_end_hour     * 60 + cfg.morning_end_min
        aft_start      = cfg.afternoon_start_hour * 60 + cfg.afternoon_start_min
        cutoff_mins    = cfg.trade_cutoff_hour    * 60 + cfg.trade_cutoff_min
        in_morning     = start_mins <= total_minutes <= morning_end
        in_afternoon   = aft_start  <= total_minutes <  cutoff_mins
        return in_morning or in_afternoon

    # ──────────────────────────────────────────────────
    # PARTIAL BOOKING HELPER
    # ──────────────────────────────────────────────────
    # NOTE: NIFTY options trade in full lots (1 lot = 65 qty).
    # Partial booking does NOT split the lot — it locks in profit
    # by tightening the trailing SL to breakeven. The full lot
    # exits together when TP/SL/trail hits.

    # ──────────────────────────────────────────────────
    # STRATEGY EXECUTION
    # ──────────────────────────────────────────────────

    async def _run_strategy(self):
        """
        VOLUME-FLOW Strategy for NIFTY 50 Options
        ════════════════════════════════════════════════════════════
        High-conviction, low-frequency: 2-3 trades/day, wider targets.
        Uses aggregate volume flow across all 50 stocks as primary signal.

        ENTRY LOGIC:
          1. Compute net volume flow score (-100 to +100) across NIFTY 50
             - Volume-weighted price direction (60% weight)
             - Buy/sell order book pressure (40% weight)
          2. CE entry when: flow_score ≥ +30 AND ≥15 stocks surging up
                            AND NIFTY above EMA AND VIX ok
          3. PE entry when: flow_score ≤ -30 AND ≥15 stocks surging down
                            AND NIFTY below EMA AND VIX ok
          4. Confirmation: sustained for 3+ consecutive checks (~15 seconds)

        EXIT RULES (SWING-ISH):
          • Profit target: 20% (wider — let winners run)
          • Stop loss: 10%
          • Trailing SL: trigger at 8%, trail 4% below peak
          • Partial book: 50% at 10%
          • Max hold: 30 minutes
          • Volume reversal: flow flips hard against position (sustained 8 ticks)
          • Time exit: force-close at cutoff
        """
        cfg = self.config
        now = datetime.now()

        # ── Daily counter reset ──────────────────────────────────────────────
        today_str = now.strftime("%Y-%m-%d")
        if today_str != self._trade_date:
            self._trade_date          = today_str
            self._ce_day_count        = 0
            self._pe_day_count        = 0
            self._ce_reentry_used     = False
            self._pe_reentry_used     = False
            self._ce_reentry_available = False
            self._pe_reentry_available = False
            self._ce_last_exit_profitable = False
            self._pe_last_exit_profitable = False
            self._ce_entry_flow       = 0.0
            self._pe_entry_flow       = 0.0
            self._flow_time_history.clear()

        # ── Time & Power Hours ───────────────────────────────────────────────
        total_minutes = now.hour * 60 + now.minute
        start_mins    = cfg.trade_start_hour  * 60 + cfg.trade_start_min
        cutoff_mins   = cfg.trade_cutoff_hour * 60 + cfg.trade_cutoff_min
        within_hours  = start_mins <= total_minutes < cutoff_mins
        past_cutoff   = total_minutes >= cutoff_mins
        in_power_zone = within_hours and self._in_power_hours(cfg, total_minutes)

        if cfg.use_time_filter and not within_hours and not past_cutoff:
            return

        # ── Volume Flow Analysis (PRIMARY SIGNAL) ────────────────────────────
        vol_signals = self._cached_vol_signals  # computed once per tick in on_zerodha_tick
        flow_score     = vol_signals["net_flow_score"]
        stocks_up      = vol_signals["stocks_up"]
        stocks_down    = vol_signals["stocks_down"]
        buy_pressure   = vol_signals["buy_pressure"]
        wtd_up_pct     = vol_signals["weighted_up_pct"]
        wtd_down_pct   = vol_signals["weighted_down_pct"]
        has_vol_data   = vol_signals["has_volume_data"]

        # ── Top-10 Leaders (secondary confirmation) ──────────────────────────
        top10_adv_count = 0; top10_dec_count = 0
        top10_adv_wt    = 0.0; top10_dec_wt  = 0.0
        for sym in TOP10_SYMS:
            d  = self.stock_dir.get(sym, "flat")
            wt = SYM_TO_WT[sym]
            if d == "up":
                top10_adv_count += 1; top10_adv_wt += wt
            elif d == "down":
                top10_dec_count += 1; top10_dec_wt += wt

        # ── NIFTY EMA Trend ─────────────────────────────────────────────────
        nifty_above_ema = False
        nifty_below_ema = False
        if len(self.price_history) >= 2:
            hist = list(self.price_history)[-10:]
            ema  = hist[0]
            for p in hist[1:]:
                ema = ema * 0.75 + p * 0.25
            nifty_above_ema = self.nifty > ema
            nifty_below_ema = self.nifty < ema
        elif self.nifty_open > 0:
            nifty_above_ema = self.nifty > self.nifty_open
            nifty_below_ema = self.nifty < self.nifty_open

        # ── VIX Check ────────────────────────────────────────────────────────
        vix_ok_ce = self.vix <= cfg.vix_max_ce
        vix_ok_pe = cfg.vix_min_pe <= self.vix <= cfg.vix_max_pe

        # ── Debug: log volume signals every 30 seconds ────────────────────────
        now_mono = time.monotonic()
        if now_mono - self._last_signal_log >= 30.0:
            self._last_signal_log = now_mono
            vol_tag = f"buy_pres={buy_pressure:.0f}%" if has_vol_data else "no_vol_data"
            await self._log(
                f"📈 Flow: {flow_score:+.0f} | Up:{stocks_up} Dn:{stocks_down} | "
                f"Wtd↑{wtd_up_pct:.0f}% ↓{wtd_down_pct:.0f}% | {vol_tag} | "
                f"EMA:{'above' if nifty_above_ema else 'below'} | VIX:{self.vix:.1f}",
                "info"
            )

        # ── Risk Controls ────────────────────────────────────────────────────
        # Post-profit cooldown: 5 min (300s) after a profitable exit to avoid chasing
        ce_cooldown = 300.0 if self._ce_last_exit_profitable else cfg.cooldown_seconds
        pe_cooldown = 300.0 if self._pe_last_exit_profitable else cfg.cooldown_seconds
        ce_cooled = (self._last_ce_exit_time is None or
                     now_mono - self._last_ce_exit_time >= ce_cooldown)
        pe_cooled = (self._last_pe_exit_time is None or
                     now_mono - self._last_pe_exit_time >= pe_cooldown)
        # Reset post-profit flag once cooldown has elapsed
        if ce_cooled and self._ce_last_exit_profitable:
            self._ce_last_exit_profitable = False
        if pe_cooled and self._pe_last_exit_profitable:
            self._pe_last_exit_profitable = False
        ce_cap_ok = cfg.max_trades_per_day == 0 or self._ce_day_count < cfg.max_trades_per_day
        pe_cap_ok = cfg.max_trades_per_day == 0 or self._pe_day_count < cfg.max_trades_per_day

        atm_strike = round(self.nifty / 50) * 50

        # ══════════════════════════════════════════════════════════════════════
        # CE EXIT
        # ══════════════════════════════════════════════════════════════════════
        if self.open_ce:
            entry   = self.open_ce.entry
            ltp     = self.open_ce.ltp
            pnl     = self.open_ce.pnl
            pnl_pct = ((ltp - entry) / entry * 100.0) if entry > 0 else 0.0

            ce_hold_secs = (now_mono - self._ce_entry_time) if self._ce_entry_time else 999
            in_grace = ce_hold_secs < 15.0  # 15-second grace for volume strategy

            if ltp > self._ce_max_ltp:
                self._ce_max_ltp = ltp
            if pnl_pct >= cfg.trail_trigger_pct:
                self._ce_trail_active = True

            # ── Partial Booking (lock profit — keep full lot) ────────────
            # When profit hits partial_tp_pct, ensure trail is active and
            # SL floor is at least breakeven+2%. Never lower existing trail.
            if (cfg.use_partial_booking and
                    not self._ce_partial_booked and
                    pnl_pct >= cfg.partial_tp_pct):
                self._ce_partial_booked = True
                lock_floor = entry * 1.02  # minimum SL = breakeven+2%
                self._ce_max_ltp = max(self._ce_max_ltp, lock_floor)
                self._ce_trail_active = True
                trail_sl_now = self._ce_max_ltp * (1.0 - cfg.trail_pct / 100.0)
                lock_pct = (trail_sl_now - entry) / entry * 100
                await self._log(
                    f"💛 CE PROFIT LOCK +{pnl_pct:.0f}% — trail SL locked at +{lock_pct:.1f}%",
                    "buy"
                )

            trail_sl  = self._ce_max_ltp * (1.0 - cfg.trail_pct / 100.0)
            trail_hit = (not in_grace) and self._ce_trail_active and ltp < trail_sl

            tp_hit    = pnl_pct >= cfg.profit_target_pct
            sl_hit    = (not in_grace) and pnl_pct <= -cfg.stop_loss_pct

            # Volume reversal: flow flips negative (sustained)
            vol_reversal = False
            if not in_grace and flow_score <= -15 and stocks_down >= 25:
                self._ce_rev_count += 1
            else:
                self._ce_rev_count = max(0, self._ce_rev_count - 1)
            vol_reversal = self._ce_rev_count >= self._REV_CONFIRM_TICKS

            vix_break = (not in_grace) and self.vix > cfg.vix_max_ce + 5.0
            time_exit = cfg.use_time_filter and past_cutoff
            # Dynamic hold time: extend to 60 min when trade is in profit
            effective_hold = 3600.0 if pnl_pct > 0 else cfg.max_hold_seconds
            hold_exit = (cfg.use_max_hold_time and
                         self._ce_entry_time is not None and
                         now_mono - self._ce_entry_time >= effective_hold)

            if tp_hit or trail_hit or sl_hit or vol_reversal or vix_break or time_exit or hold_exit:
                why = ("Target ✅"            if tp_hit       else
                       "Trailing SL 📉"       if trail_hit    else
                       "SL Hit ❌"            if sl_hit       else
                       "Max Hold ⏰"          if hold_exit    else
                       "Volume Reversal 🔄"   if vol_reversal else
                       "VIX Spike ⚡"         if vix_break    else
                       "Time Exit 🕑")
                await self._close_trade(self.open_ce, pnl, why)
                self._ce_last_exit_profitable = pnl_pct > 0
                self.open_ce = None
                self._option_tokens.pop("CE", None)
                self._ce_trail_active   = False
                self._ce_max_ltp        = 0.0
                self._ce_partial_booked = False
                self._ce_entry_time     = None
                self._ce_rev_count      = 0
                self._last_ce_exit_time = now_mono
                if self._ce_last_exit_profitable:
                    await self._log(
                        f"⏳ Post-profit cooldown: 5 min before next CE (need flow≥30, 25+ stocks, flow rising)",
                        "info"
                    )
                if sl_hit and cfg.use_reentry and not self._ce_reentry_used:
                    self._ce_reentry_available = True
                    self._last_ce_sl_time      = now_mono

        # ══════════════════════════════════════════════════════════════════════
        # PE EXIT
        # ══════════════════════════════════════════════════════════════════════
        if self.open_pe:
            entry   = self.open_pe.entry
            ltp     = self.open_pe.ltp
            pnl     = self.open_pe.pnl
            pnl_pct = ((ltp - entry) / entry * 100.0) if entry > 0 else 0.0

            pe_hold_secs = (now_mono - self._pe_entry_time) if self._pe_entry_time else 999
            in_grace = pe_hold_secs < 15.0

            if ltp > self._pe_max_ltp:
                self._pe_max_ltp = ltp
            if pnl_pct >= cfg.trail_trigger_pct:
                self._pe_trail_active = True

            # ── Partial Booking (lock profit — keep full lot) ────────────
            # When profit hits partial_tp_pct, ensure trail is active and
            # SL floor is at least breakeven+2%. Never lower existing trail.
            if (cfg.use_partial_booking and
                    not self._pe_partial_booked and
                    pnl_pct >= cfg.partial_tp_pct):
                self._pe_partial_booked = True
                lock_floor = entry * 1.02  # minimum SL = breakeven+2%
                self._pe_max_ltp = max(self._pe_max_ltp, lock_floor)
                self._pe_trail_active = True
                trail_sl_now = self._pe_max_ltp * (1.0 - cfg.trail_pct / 100.0)
                lock_pct = (trail_sl_now - entry) / entry * 100
                await self._log(
                    f"💛 PE PROFIT LOCK +{pnl_pct:.0f}% — trail SL locked at +{lock_pct:.1f}%",
                    "sell"
                )

            trail_sl  = self._pe_max_ltp * (1.0 - cfg.trail_pct / 100.0)
            trail_hit = (not in_grace) and self._pe_trail_active and ltp < trail_sl

            tp_hit    = pnl_pct >= cfg.profit_target_pct
            sl_hit    = (not in_grace) and pnl_pct <= -cfg.stop_loss_pct

            # Volume reversal: flow flips positive (sustained)
            vol_reversal = False
            if not in_grace and flow_score >= 15 and stocks_up >= 25:
                self._pe_rev_count += 1
            else:
                self._pe_rev_count = max(0, self._pe_rev_count - 1)
            vol_reversal = self._pe_rev_count >= self._REV_CONFIRM_TICKS

            vix_drop  = (not in_grace) and self.vix < cfg.vix_min_pe - 5.0
            time_exit = cfg.use_time_filter and past_cutoff
            # Dynamic hold time: extend to 60 min when trade is in profit
            effective_hold = 3600.0 if pnl_pct > 0 else cfg.max_hold_seconds
            hold_exit = (cfg.use_max_hold_time and
                         self._pe_entry_time is not None and
                         now_mono - self._pe_entry_time >= effective_hold)

            if tp_hit or trail_hit or sl_hit or vol_reversal or vix_drop or time_exit or hold_exit:
                why = ("Target ✅"            if tp_hit       else
                       "Trailing SL 📉"       if trail_hit    else
                       "SL Hit ❌"            if sl_hit       else
                       "Max Hold ⏰"          if hold_exit    else
                       "Volume Reversal 🔄"   if vol_reversal else
                       "VIX Drop ⚡"          if vix_drop     else
                       "Time Exit 🕑")
                await self._close_trade(self.open_pe, pnl, why)
                self._pe_last_exit_profitable = pnl_pct > 0
                self.open_pe = None
                self._option_tokens.pop("PE", None)
                self._pe_trail_active   = False
                self._pe_max_ltp        = 0.0
                self._pe_partial_booked = False
                self._pe_entry_time     = None
                self._pe_rev_count      = 0
                self._last_pe_exit_time = now_mono
                if self._pe_last_exit_profitable:
                    await self._log(
                        f"⏳ Post-profit cooldown: 5 min before next PE (need flow≤-30, 25+ stocks, flow rising)",
                        "info"
                    )
                if sl_hit and cfg.use_reentry and not self._pe_reentry_used:
                    self._pe_reentry_available = True
                    self._last_pe_sl_time      = now_mono

        # ══════════════════════════════════════════════════════════════════════
        # CE ENTRY — Volume Flow Based
        #   Primary: flow_score ≥ +20, ≥20 stocks up (40% of NIFTY 50)
        #   OR: weighted_up ≥ 55% (heavy stocks dominating upside)
        #   Confirmation: NIFTY above EMA + VIX ok
        # ══════════════════════════════════════════════════════════════════════
        if not self.open_ce and not self.open_pe and cfg.enable_ce and in_power_zone and ce_cooled and ce_cap_ok:
            # Post-profit re-entry: require stronger signal + flow must be rising
            # This prevents chasing an exhausted move right after a target hit
            is_post_profit_ce = self._ce_day_count > 0 and self._ce_entry_flow > 0
            if is_post_profit_ce:
                vol_ce_signal = (
                    flow_score >= 30 and
                    (stocks_up >= 25 or wtd_up_pct >= 60) and
                    flow_score > self._ce_entry_flow  # flow must be higher than last entry
                )
            else:
                # Normal entry: standard thresholds
                vol_ce_signal = (
                    flow_score >= 20 and
                    (stocks_up >= 20 or wtd_up_pct >= 55)
                )

            # EMA as soft confirmation: flow ≥20 already means strong breadth, so override EMA
            ema_ok = nifty_above_ema or flow_score >= 20

            # Momentum quality: flow must be rising, accelerating, and sustained
            # Prevents entering at the peak of a spike that's about to reverse
            momentum_ok, momentum_reason = self._flow_momentum_ok("CE")

            ce_signal = vol_ce_signal and ema_ok and vix_ok_ce and momentum_ok

            if vol_ce_signal and ema_ok and vix_ok_ce and not momentum_ok:
                # Log why momentum blocked the entry (throttled to every 30s)
                if now_mono - getattr(self, '_last_mom_log_ce', 0) >= 30.0:
                    self._last_mom_log_ce = now_mono
                    await self._log(f"⏸️ CE signal ready but momentum weak: {momentum_reason}", "info")

            if ce_signal:
                entered = await self._enter_position("CE", atm_strike)
                if entered:
                    self._ce_trail_active   = False
                    self._ce_partial_booked = False
                    self._ce_max_ltp        = self.open_ce.ltp if self.open_ce else 0.0
                    self._ce_entry_time     = now_mono
                    self._ce_entry_flow     = flow_score   # track for post-profit comparison
                    self._ce_day_count     += 1
                    bp_tag = f" buy_pres={buy_pressure:.0f}%" if has_vol_data else ""
                    post_tag = " [POST-PROFIT: stronger signal confirmed]" if is_post_profit_ce else ""
                    await self._log(
                        f"📊 CE entry: flow={flow_score:+.0f} "
                        f"stocks_up={stocks_up}/50 wtd={wtd_up_pct:.0f}%{bp_tag}{post_tag} "
                        f"| {momentum_reason}",
                        "info"
                    )

            # ── Re-entry after SL ─────────────────────────────────────────
            elif (cfg.use_reentry and
                  self._ce_reentry_available and
                  not self._ce_reentry_used and
                  self._last_ce_sl_time is not None and
                  now_mono - self._last_ce_sl_time >= cfg.reentry_cooldown_seconds and
                  flow_score >= 25 and stocks_up >= 22):
                reentry_qty = self.LOT_SIZE  # Always trade full lots (NIFTY lot = 65)
                entered = await self._enter_position("CE", atm_strike,
                                                      override_qty=reentry_qty)
                if entered:
                    self._ce_trail_active      = False
                    self._ce_partial_booked    = False
                    self._ce_max_ltp           = self.open_ce.ltp if self.open_ce else 0.0
                    self._ce_entry_time        = now_mono
                    self._ce_entry_flow        = flow_score
                    self._ce_day_count        += 1
                    self._ce_reentry_available = False
                    self._ce_reentry_used      = True
                    await self._log(
                        f"🔁 CE RE-ENTRY {reentry_qty}qty (flow still bullish)", "info"
                    )

        # ══════════════════════════════════════════════════════════════════════
        # PE ENTRY — Volume Flow Based
        #   Primary: flow_score ≤ -20, ≥20 stocks down (40% of NIFTY 50)
        #   OR: weighted_down ≥ 55% (heavy stocks dominating downside)
        #   Confirmation: NIFTY below EMA + VIX ok
        # ══════════════════════════════════════════════════════════════════════
        if not self.open_pe and not self.open_ce and cfg.enable_pe and in_power_zone and pe_cooled and pe_cap_ok:
            # Post-profit re-entry: require stronger signal + flow must be rising
            is_post_profit_pe = self._pe_day_count > 0 and self._pe_entry_flow < 0
            if is_post_profit_pe:
                vol_pe_signal = (
                    flow_score <= -30 and
                    (stocks_down >= 25 or wtd_down_pct >= 60) and
                    flow_score < self._pe_entry_flow  # flow must be more negative than last entry
                )
            else:
                # Normal entry: standard thresholds
                vol_pe_signal = (
                    flow_score <= -20 and
                    (stocks_down >= 20 or wtd_down_pct >= 55)
                )

            # EMA as soft confirmation: flow ≤-20 already means strong breadth, so override EMA
            ema_ok = nifty_below_ema or flow_score <= -20

            # Momentum quality: flow must be falling, accelerating, and sustained
            momentum_ok, momentum_reason = self._flow_momentum_ok("PE")

            pe_signal = vol_pe_signal and ema_ok and vix_ok_pe and momentum_ok

            if vol_pe_signal and ema_ok and vix_ok_pe and not momentum_ok:
                if now_mono - getattr(self, '_last_mom_log_pe', 0) >= 30.0:
                    self._last_mom_log_pe = now_mono
                    await self._log(f"⏸️ PE signal ready but momentum weak: {momentum_reason}", "info")

            if pe_signal:
                entered = await self._enter_position("PE", atm_strike)
                if entered:
                    self._pe_trail_active   = False
                    self._pe_partial_booked = False
                    self._pe_max_ltp        = self.open_pe.ltp if self.open_pe else 0.0
                    self._pe_entry_time     = now_mono
                    self._pe_entry_flow     = flow_score   # track for post-profit comparison
                    self._pe_day_count     += 1
                    sp_tag = f" sell_pres={100 - buy_pressure:.0f}%" if has_vol_data else ""
                    post_tag = " [POST-PROFIT: stronger signal confirmed]" if is_post_profit_pe else ""
                    await self._log(
                        f"📊 PE entry: flow={flow_score:+.0f} "
                        f"stocks_down={stocks_down}/50 wtd={wtd_down_pct:.0f}%{sp_tag}{post_tag} "
                        f"| {momentum_reason}",
                        "info"
                    )

            # ── Re-entry after SL ─────────────────────────────────────────
            elif (cfg.use_reentry and
                  self._pe_reentry_available and
                  not self._pe_reentry_used and
                  self._last_pe_sl_time is not None and
                  now_mono - self._last_pe_sl_time >= cfg.reentry_cooldown_seconds and
                  flow_score <= -25 and stocks_down >= 22):
                reentry_qty = self.LOT_SIZE  # Always trade full lots (NIFTY lot = 65)
                entered = await self._enter_position("PE", atm_strike,
                                                      override_qty=reentry_qty)
                if entered:
                    self._pe_trail_active      = False
                    self._pe_partial_booked    = False
                    self._pe_max_ltp           = self.open_pe.ltp if self.open_pe else 0.0
                    self._pe_entry_time        = now_mono
                    self._pe_entry_flow        = flow_score
                    self._pe_day_count        += 1
                    self._pe_reentry_available = False
                    self._pe_reentry_used      = True
                    await self._log(
                        f"🔁 PE RE-ENTRY {reentry_qty}qty (flow still bearish)", "info"
                    )

    # ──────────────────────────────────────────────────
    # OPTION ENTRY HELPER (strategy + manual both use this)
    # ──────────────────────────────────────────────────

    async def _enter_position(self, trade_type: str, strike: int,
                               override_qty: int = None) -> bool:
        """
        Open a paper position at the live Zerodha ATM option price.

        Price source priority:
          1. WebSocket LTP cache  — already live from subscribed NFO ticks (preferred)
          2. Zerodha REST /quote/ltp — one-time REST call if cache has no tick yet
          3. Skip entry entirely  — if neither source has a price (market closed /
                                    credentials not set)

        override_qty: if provided, use this qty instead of LOT_SIZE (e.g. for re-entry
                      at half-lot after a stop-loss).

        Returns True if entry opened, False if no price available.
        """
        from services.zerodha_stream import zerodha_stream

        t     = TradeType.CE if trade_type.upper() == "CE" else TradeType.PE
        is_ce = (t == TradeType.CE)
        otype = t.value  # "CE" or "PE"

        # ── 0. Auto-reload NFO instruments if token not found ─────────────
        token = _nfo.get_option_token(strike, otype)
        if token is None and _nfo.is_loaded():
            # Strike moved outside loaded range — re-filter around current ATM
            _nfo.reload_around(strike, strike_width=20)
            token = _nfo.get_option_token(strike, otype)

        # ── 1. WebSocket cache (primary) ──────────────────────────────────
        premium = self._option_ltp_cache.get(token) if token else None
        src_tag = "WS"

        # ── 2. REST fallback if no WS tick yet ────────────────────────────
        if premium is None:
            rest_ltp, rest_token = await fetch_nifty_option_ltp(
                self._api_key, self._access_token, strike, otype
            )
            if rest_ltp is not None:
                premium = rest_ltp
                src_tag = "REST"
                # If REST gave us a token we didn't have, remember it
                if rest_token and not token:
                    token = rest_token

        # ── 3. No price available ─────────────────────────────────────────
        if premium is None:
            # Throttle this warning — only log once per 60s per direction
            now_mono = time.monotonic()
            last_warn = self._last_price_warn.get(otype, 0)
            if now_mono - last_warn >= 60.0:
                await self._log(
                    f"⚠ {otype} entry skipped: NIFTY {strike} {otype} price not available "
                    f"from Zerodha (market may be closed or instruments not loaded)",
                    "warn",
                )
                self._last_price_warn[otype] = now_mono
            return False

        # ── Create position ───────────────────────────────────────────────
        breadth_tag = (
            f"{self.wtd_adv_pct:.1f}%" if is_ce
            else f"{100 - self.wtd_adv_pct:.1f}%"
        )
        qty = override_qty if override_qty is not None else self.LOT_SIZE
        pos = OpenPosition(
            strike=strike,
            type=t,
            entry=premium,
            ltp=premium,
            pnl=0.0,
            qty=qty,
            breadth_at_entry=breadth_tag,
            opened_at=datetime.now().isoformat(),
        )
        if is_ce:
            self.open_ce = pos
        else:
            self.open_pe = pos

        # ── Track token for ongoing position LTP updates ──────────────────
        if token:
            self._option_tokens[otype] = token
            # If we got the token from REST (not in the pre-subscribed set), subscribe now
            if not _nfo.is_option_token(token):
                asyncio.create_task(zerodha_stream.subscribe_tokens([token], "ltp"))

        direction   = "Wtd-Adv" if is_ce else "Wtd-Dec"
        breadth_pct = self.wtd_adv_pct if is_ce else (100 - self.wtd_adv_pct)
        raw_count   = self.raw_adv if is_ce else self.raw_dec
        icon        = "🟢" if is_ce else "🔴"
        await self._log(
            f"{icon} {otype} ENTRY NIFTY {strike} {otype} @ ₹{premium:.2f} [{src_tag}] | "
            f"{direction}:{breadth_pct:.1f}% ({raw_count} stocks) | VIX:{self.vix:.2f}",
            "buy" if is_ce else "sell",
        )
        return True

    # ──────────────────────────────────────────────────
    # MANUAL PAPER TRADE (dashboard buttons)
    # ──────────────────────────────────────────────────

    async def manual_entry(self, trade_type: str, strike: int, premium: float):
        """
        Force-open a paper position from the dashboard.

        If the caller supplies premium > 0 AND we have no Zerodha credentials,
        we use the supplied premium as a fallback (lets the user test without live feed).
        If Zerodha is connected, we always fetch the real live option LTP and ignore
        the caller-supplied premium — the UI pre-fills the field with the live price
        anyway so this keeps behaviour consistent.
        """
        from services.zerodha_stream import zerodha_stream

        t     = TradeType.CE if trade_type.upper() == "CE" else TradeType.PE
        is_ce = (t == TradeType.CE)
        otype = t.value

        # ── 1. WebSocket cache (primary) ──────────────────────────────────
        token      = _nfo.get_option_token(strike, otype)
        ws_ltp     = self._option_ltp_cache.get(token) if token else None

        # ── 2. REST fallback ──────────────────────────────────────────────
        rest_ltp = None
        rest_token = None
        if ws_ltp is None:
            rest_ltp, rest_token = await fetch_nifty_option_ltp(
                self._api_key, self._access_token, strike, otype
            )
            if rest_ltp is not None and rest_token and not token:
                token = rest_token

        # ── 3. User-supplied premium as last resort ───────────────────────
        if ws_ltp is not None:
            entry_price = ws_ltp
            src_tag     = "Zerodha WS"
        elif rest_ltp is not None:
            entry_price = rest_ltp
            src_tag     = "Zerodha REST"
        else:
            entry_price = premium        # UI-supplied value
            src_tag     = "Manual"

        pos = OpenPosition(
            strike=strike,
            type=t,
            entry=entry_price,
            ltp=entry_price,
            pnl=0.0,
            qty=self.LOT_SIZE,
            breadth_at_entry=f"{src_tag} | Wtd:{self.wtd_adv_pct:.1f}%",
            opened_at=datetime.now().isoformat(),
        )
        if is_ce:
            self.open_ce = pos
        else:
            self.open_pe = pos

        # Track token for ongoing WebSocket LTP updates
        if token:
            self._option_tokens[otype] = token
            # Subscribe if not already in the pre-loaded set
            if not _nfo.is_option_token(token):
                asyncio.create_task(zerodha_stream.subscribe_tokens([token], "ltp"))

        icon = "🟢" if is_ce else "🔴"
        await self._log(
            f"{icon} MANUAL {otype} ENTRY — NIFTY {strike} {otype} @ ₹{entry_price:.2f} [{src_tag}]",
            "buy" if is_ce else "sell",
        )
        await self._broadcast()

    async def manual_exit(self, trade_type: str):
        """
        Force-close a paper position from the dashboard.
        """
        t = TradeType.CE if trade_type.upper() == "CE" else TradeType.PE
        pos = self.open_ce if t == TradeType.CE else self.open_pe
        if not pos:
            await self._log(f"⚠ No open {t.value} position to exit", "warn")
            return
        pnl = (pos.ltp - pos.entry) * pos.qty
        await self._close_trade(pos, pnl, "Manual Exit")
        if t == TradeType.CE:
            self.open_ce = None
        else:
            self.open_pe = None
        self._option_tokens.pop(t.value, None)
        await self._broadcast()

    async def _close_trade(self, pos: OpenPosition, pnl: float, reason: str):
        self._trade_counter += 1
        now = datetime.now()
        exit_iso = now.isoformat()
        entry_iso = pos.opened_at or exit_iso  # fallback if missing

        # Calculate Zerodha charges (brokerage + STT + exchange + GST etc.)
        charges_detail = calculate_charges(pos.entry, pos.ltp, pos.qty)
        total_charges = charges_detail["total"]
        net_pnl = round(pnl - total_charges, 2)

        trade = Trade(
            id=self._trade_counter,
            time=exit_iso,
            symbol=f"NIFTY {pos.strike} {pos.type.value}",
            type=pos.type,
            strike=pos.strike,
            qty=pos.qty,
            entry_price=round(pos.entry, 2),
            exit_price=round(pos.ltp, 2),
            pnl=round(pnl, 2),
            trigger=reason,
            breadth_at_entry=pos.breadth_at_entry,
            status=TradeStatus.CLOSED,
            entry_time=entry_iso,
            exit_time=exit_iso,
            charges=total_charges,
            net_pnl=net_pnl,
            charges_detail=charges_detail,
        )
        self.trades.insert(0, trade)
        self.total_pnl += net_pnl   # total P&L is now NET (after charges)
        sign = "+" if net_pnl >= 0 else ""
        t = pos.type.value
        await self._log(
            f"{'🟢' if t=='CE' else '🔴'} {t} CLOSED {sign}₹{net_pnl:.0f} net "
            f"(gross ₹{pnl:+.0f} − charges ₹{total_charges:.0f}) [{reason}]",
            "buy" if net_pnl >= 0 else "sell"
        )

    # ──────────────────────────────────────────────────
    # SNAPSHOT BUILDER
    # ──────────────────────────────────────────────────

    def build_snapshot(self) -> MarketSnapshot:
        chg_pct = ((self.nifty - self.nifty_open) / self.nifty_open * 100) if self.nifty_open else 0

        # ── Volume flow signals (use cached from last tick) ─────────────
        vol_signals = self._cached_vol_signals
        flow_score    = vol_signals["net_flow_score"]
        stocks_up     = vol_signals["stocks_up"]
        stocks_down   = vol_signals["stocks_down"]
        wtd_up_pct    = vol_signals["weighted_up_pct"]
        wtd_down_pct  = vol_signals["weighted_down_pct"]
        buy_pressure  = vol_signals["buy_pressure"]
        has_vol_data  = vol_signals["has_volume_data"]

        # ── Compute EMA for signal display ───────────────────────────────
        nifty_above_ema = False
        nifty_below_ema = False
        if len(self.price_history) >= 2:
            hist = list(self.price_history)[-10:]
            ema = hist[0]
            for p in hist[1:]:
                ema = ema * 0.75 + p * 0.25
            nifty_above_ema = self.nifty > ema
            nifty_below_ema = self.nifty < ema
        elif self.nifty_open > 0:
            nifty_above_ema = self.nifty > self.nifty_open
            nifty_below_ema = self.nifty < self.nifty_open

        vix_ok_ce = self.vix <= self.config.vix_max_ce
        vix_ok_pe = self.config.vix_min_pe <= self.vix <= self.config.vix_max_pe

        # ── CE/PE signal (same logic as _run_strategy entry) ─────────────
        # Post-profit re-entry uses stricter thresholds
        is_post_profit_ce = self._ce_day_count > 0 and self._ce_entry_flow > 0
        if is_post_profit_ce:
            vol_ce = (flow_score >= 30 and (stocks_up >= 25 or wtd_up_pct >= 60)
                      and flow_score > self._ce_entry_flow)
        else:
            vol_ce = flow_score >= 20 and (stocks_up >= 20 or wtd_up_pct >= 55)
        ema_ok_ce = nifty_above_ema or flow_score >= 20
        ce_mom_ok, ce_mom_reason = self._flow_momentum_ok("CE")
        ce_signal = vol_ce and ema_ok_ce and vix_ok_ce and ce_mom_ok

        is_post_profit_pe = self._pe_day_count > 0 and self._pe_entry_flow < 0
        if is_post_profit_pe:
            vol_pe = (flow_score <= -30 and (stocks_down >= 25 or wtd_down_pct >= 60)
                      and flow_score < self._pe_entry_flow)
        else:
            vol_pe = flow_score <= -20 and (stocks_down >= 20 or wtd_down_pct >= 55)
        ema_ok_pe = nifty_below_ema or flow_score <= -20
        pe_mom_ok, pe_mom_reason = self._flow_momentum_ok("PE")
        pe_signal = vol_pe and ema_ok_pe and vix_ok_pe and pe_mom_ok

        stocks_data = {}
        for s in NIFTY50:
            sym = s["sym"]
            cur  = self.stock_prices[sym]
            base = self._day_open.get(sym) or self.stock_prev[sym]
            chg = round((cur - base) / base * 100, 2) if base else 0.0
            stocks_data[sym] = {
                "ltp":    round(cur, 2),
                "dir":    self.stock_dir[sym],
                "wt":     s["wt"],
                "name":   s["name"],
                "chgPct": chg,
                "top10":  sym in TOP10_SYMS,
            }
        return MarketSnapshot(
            nifty=round(self.nifty, 2),
            nifty_open=round(self.nifty_open, 2),
            nifty_high=round(self.nifty_high, 2),
            nifty_low=round(self.nifty_low, 2),
            nifty_change_pct=round(chg_pct, 3),
            vix=round(self.vix, 2),
            # Volume flow signals
            flow_score=flow_score,
            stocks_up=stocks_up,
            stocks_down=stocks_down,
            wtd_up_pct=round(wtd_up_pct, 1),
            wtd_down_pct=round(wtd_down_pct, 1),
            buy_pressure=round(buy_pressure, 1),
            has_volume_data=has_vol_data,
            ce_signal=ce_signal,
            pe_signal=pe_signal,
            ce_momentum_ok=ce_mom_ok,
            pe_momentum_ok=pe_mom_ok,
            momentum_reason=ce_mom_reason if flow_score >= 0 else pe_mom_reason,
            # Legacy fields
            vol_ratio=round(buy_pressure, 1),
            vol_spike=ce_signal,
            wtd_adv_pct=round(self.wtd_adv_pct, 1),
            raw_adv=self.raw_adv,
            raw_dec=self.raw_dec,
            raw_flat=self.raw_flat,
            breadth_bull=ce_signal,
            breadth_bear=pe_signal,
            price_history=list(self.price_history)[-80:],
            vol_history=list(self.vol_history)[-80:],
            stocks=stocks_data,
        )

    def build_algo_state(self) -> AlgoState:
        pnls = [t.pnl for t in self.trades if t.pnl is not None]
        _now = time.monotonic()
        _flowing = (
            self.live_mode
            and self._last_tick_ts is not None
            and (_now - self._last_tick_ts) < 60
        )
        # Resolve effective data_source (pure WebSocket — no REST fallback)
        #   live       → WS connected, ticks in last 60 s (market open)
        #   ws_open    → WS connected, but no ticks yet (market closed / pre-open)
        #   last_close → WS not connected; showing last persisted prices
        #   none       → never received any data
        if _flowing:
            _source = "live"
        elif self.live_mode:
            _source = "ws_open"
        elif self._had_live_data:
            _source = "last_close"
        else:
            _source = "none"

        # Include unrealized P&L from open positions (net of estimated charges)
        unrealized = 0.0
        if self.open_ce:
            gross = (self.open_ce.ltp - self.open_ce.entry) * self.open_ce.qty
            est_charges = estimate_charges_for_open(self.open_ce.entry, self.open_ce.ltp, self.open_ce.qty)
            unrealized += gross - est_charges
        if self.open_pe:
            gross = (self.open_pe.ltp - self.open_pe.entry) * self.open_pe.qty
            est_charges = estimate_charges_for_open(self.open_pe.entry, self.open_pe.ltp, self.open_pe.qty)
            unrealized += gross - est_charges

        return AlgoState(
            running=self.running,
            broker_connected=self.live_mode,
            data_flowing=_flowing,
            data_stale=self._had_live_data and not self.live_mode,
            data_source=_source,
            last_saved_at=self.last_saved_at,
            total_pnl=round(self.total_pnl + unrealized, 2),
            trade_count=len(self.trades),
            win_count=sum(1 for p in pnls if p > 0),
            ce_count=sum(1 for t in self.trades if t.type == TradeType.CE),
            pe_count=sum(1 for t in self.trades if t.type == TradeType.PE),
            best_trade=max(pnls) if pnls else None,
            worst_trade=min(pnls) if pnls else None,
            open_ce=self.open_ce,
            open_pe=self.open_pe,
        )

    async def _broadcast(self):
        if self._on_update:
            await self._on_update(
                self.build_snapshot(),
                self.build_algo_state(),
                self.trades[:50],
                self.config,
            )

    async def _log(self, msg: str, level: str = "info"):
        if self._on_log:
            await self._on_log(msg, level)

    async def broadcast_log(self, msg: str, level: str = "info"):
        """Public alias for _log — used by routers to push messages to frontend."""
        await self._log(msg, level)


# Global singleton
engine = StrategyEngine()
