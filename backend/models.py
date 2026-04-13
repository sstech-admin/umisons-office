from pydantic import BaseModel, Field
from typing import Optional, List, Dict
from datetime import datetime
from enum import Enum


class TradeType(str, Enum):
    CE = "CE"
    PE = "PE"


class TradeStatus(str, Enum):
    OPEN = "OPEN"
    CLOSED = "CLOSED"


class StrategyConfig(BaseModel):
    # ═══════════════════════════════════════════════════════════════════════════
    #  VOLUME-FLOW STRATEGY — NIFTY 50 Options
    #  High-conviction, low-frequency: 2-3 trades/day with wider targets.
    #  Uses aggregate volume flow across all 50 NIFTY stocks as primary signal.
    #  Typical hold time: 10-30 minutes. Max hold: 30 minutes.
    # ═══════════════════════════════════════════════════════════════════════════

    # ── Entry: Top-10 Leaders (secondary confirmation) ──────────────────────
    top10_min_count:  int   = 3      # only 3 of 10 needed (volume is primary signal)
    top10_min_weight: float = 10.0   # lightweight confirmation

    # ── Entry: NIFTY Momentum ────────────────────────────────────────────────
    nifty_min_move_pts: float = 5.0   # minimum move from open

    # ── Entry: Breadth (disabled — volume flow replaces this) ────────────────
    use_breadth_filter: bool  = False
    breadth_ce_min:     float = 35.0
    breadth_pe_min:     float = 35.0

    # ── Entry: VIX ───────────────────────────────────────────────────────────
    vix_max_ce: float = 28.0   # allow CE trades up to VIX 28
    vix_min_pe: float = 10.0   # PE ok even at low VIX
    vix_max_pe: float = 35.0   # PE ok up to VIX 35

    # ── RSI Filter (disabled — volume flow is primary) ───────────────────────
    use_rsi_filter: bool  = False
    rsi_period:     int   = 14
    rsi_ce_min:     float = 48.0
    rsi_pe_max:     float = 52.0

    # ── VWAP Filter (disabled — volume flow is primary) ──────────────────────
    use_vwap_filter: bool = False

    # ── Tick Slope (disabled — volume flow is primary) ───────────────────────
    use_tick_slope:    bool = False
    tick_slope_bars:   int  = 3

    # ── Entry: Time Filter (IST) ─────────────────────────────────────────────
    use_time_filter:   bool = True
    trade_start_hour:  int  = 9
    trade_start_min:   int  = 20     # start at 9:20 (let opening volatility settle)
    trade_cutoff_hour: int  = 15
    trade_cutoff_min:  int  = 15     # trade till 3:15 PM

    # ── Power Hours Filter ───────────────────────────────────────────────────
    #   Morning  : 9:20 – 11:45 (full morning session)
    #   Afternoon: 12:45 – 15:15 (afternoon + closing momentum)
    use_power_hours:          bool = True
    morning_end_hour:         int  = 11
    morning_end_min:          int  = 45
    afternoon_start_hour:     int  = 12
    afternoon_start_min:      int  = 45

    # ── Exit: Profit Target & Stop Loss ──────────────────────────────────────
    # WIDER targets for volume-based strategy — let winners run.
    profit_target_pct: float = 20.0   # exit at 20% gain (higher conviction = bigger targets)
    stop_loss_pct:     float = 7.0    # exit at 7% loss (tighter SL, R:R ~3:1 with 20% TP)

    # ── Exit: Trailing Stop-Loss ─────────────────────────────────────────────
    trail_trigger_pct: float = 8.0    # activate trail at 8% gain
    trail_pct:         float = 4.0    # trail 4% below peak (wider trail = let profits run)

    # ── Exit: Partial Profit Booking ─────────────────────────────────────────
    # Book 50% early to lock in gains, let rest ride with trailing SL.
    use_partial_booking: bool  = True
    partial_tp_pct:      float = 10.0   # book 50% when up 10%

    # ── Exit: Max Hold Time ──────────────────────────────────────────────────
    # 30 minutes max hold (volume trades need more time to play out)
    use_max_hold_time:   bool  = True
    max_hold_seconds:    float = 1800.0   # 30 minutes

    # ── Re-entry After Stop-Loss ─────────────────────────────────────────────
    use_reentry:              bool  = True
    reentry_cooldown_seconds: float = 60.0    # 60-sec wait before re-entry
    reentry_qty_pct:          float = 50.0    # 50% position size on re-entry

    # ── Risk Controls ─────────────────────────────────────────────────────────
    cooldown_seconds:    float = 180    # 3-min cooldown (NIFTY options move fast)
    max_trades_per_day:  int   = 0      # 0 = unlimited trades per direction per day
    capital_per_trade:   float = 50000

    # ── Enable/Disable ────────────────────────────────────────────────────────
    enable_ce: bool = True
    enable_pe: bool = True
    use_weighted_breadth: bool = True


class Trade(BaseModel):
    id: int
    time: str           # ISO 8601 — kept for backward compat (= exit_time)
    symbol: str
    type: TradeType
    strike: Optional[int] = None
    qty: int = 65
    entry_price: float
    exit_price: Optional[float] = None
    pnl: Optional[float] = None        # gross P&L (before charges)
    trigger: str = ""
    breadth_at_entry: str = ""
    status: TradeStatus = TradeStatus.OPEN
    entry_idx: int = 0
    entry_time: Optional[str] = None   # ISO 8601 — when position was opened
    exit_time: Optional[str] = None    # ISO 8601 — when position was closed
    # Zerodha charges breakdown
    charges: Optional[float] = None     # total charges (brokerage + taxes)
    net_pnl: Optional[float] = None     # pnl minus charges = actual profit/loss
    charges_detail: Optional[dict] = None  # { brokerage, stt, stamp, exchange, sebi, gst }


class OpenPosition(BaseModel):
    strike: int
    type: TradeType
    entry: float
    ltp: float
    pnl: float
    qty: int = 65              # number of shares/units (NIFTY lot = 65 shares as of Feb 2025)
    breadth_at_entry: str
    opened_at: str = ""        # ISO 8601 — when this position was opened


class MarketSnapshot(BaseModel):
    nifty: float = 22450.75
    nifty_open: float = 22450.75
    nifty_high: float = 22450.75
    nifty_low: float = 22450.75
    nifty_change_pct: float = 0.0
    vix: float = 13.45
    # Volume flow signals (new strategy)
    flow_score: float = 0.0           # -100 to +100 (net buying/selling pressure)
    stocks_up: int = 0                # count of stocks with price rising
    stocks_down: int = 0              # count of stocks with price falling
    wtd_up_pct: float = 0.0           # weight-% of stocks moving up
    wtd_down_pct: float = 0.0         # weight-% of stocks moving down
    buy_pressure: float = 50.0        # buy_qty / (buy+sell) as 0-100
    has_volume_data: bool = False      # whether real volume data from Zerodha
    ce_signal: bool = False            # CE entry conditions met
    pe_signal: bool = False            # PE entry conditions met
    # Momentum quality (for UI display)
    ce_momentum_ok: bool = False       # CE flow momentum is rising + sustained
    pe_momentum_ok: bool = False       # PE flow momentum is falling + sustained
    momentum_reason: str = ""          # Human-readable momentum status
    # Legacy fields (kept for compatibility)
    vol_ratio: float = 50.0
    vol_spike: bool = False
    wtd_adv_pct: float = 50.0
    raw_adv: int = 25
    raw_dec: int = 25
    raw_flat: int = 0
    breadth_bull: bool = False
    breadth_bear: bool = False
    price_history: List[float] = Field(default_factory=list)
    vol_history: List[float] = Field(default_factory=list)
    stocks: Dict[str, dict] = Field(default_factory=dict)


class AlgoState(BaseModel):
    running: bool = False
    broker_connected: bool = False    # Zerodha WebSocket connection is open
    data_flowing: bool = False        # Ticks actually received in last 60 s
    data_stale: bool = False          # Has last-close data but WS not connected
    data_source: str = "none"         # "live" | "ws_open" | "last_close" | "none"
    last_saved_at: Optional[str] = None  # ISO timestamp of last persisted market state
    total_pnl: float = 0.0
    trade_count: int = 0
    win_count: int = 0
    ce_count: int = 0
    pe_count: int = 0
    best_trade: Optional[float] = None
    worst_trade: Optional[float] = None
    open_ce: Optional[OpenPosition] = None
    open_pe: Optional[OpenPosition] = None


class FullStateMessage(BaseModel):
    """Sent to frontend over WebSocket"""
    type: str = "state"
    market: MarketSnapshot
    algo: AlgoState
    trades: List[Trade] = Field(default_factory=list)
    config: StrategyConfig


class TokenRequest(BaseModel):
    code: str
    api_key: str
    api_secret: str


class ConnectRequest(BaseModel):
    api_key: str
    access_token: str


class StrategyStartRequest(BaseModel):
    config: StrategyConfig


class AuthUrlResponse(BaseModel):
    url: str


class TokenResponse(BaseModel):
    access_token: str
    message: str = "Token generated successfully"
