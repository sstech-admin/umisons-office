import { create } from 'zustand'

const DEFAULT_CONFIG = {
  capital_per_trade: 50000,
  enable_ce:         true,
  enable_pe:         true,
  use_weighted_breadth:  true,

  // ── Top-10 Leaders (secondary confirmation) ──────────────────────────────
  top10_min_count:   3,
  top10_min_weight:  10.0,

  // ── NIFTY Momentum ──────────────────────────────────────────────────────
  nifty_min_move_pts: 5.0,

  // ── VIX ──────────────────────────────────────────────────────────────────
  vix_max_ce:        28.0,
  vix_min_pe:        10.0,
  vix_max_pe:        35.0,

  // ── Breadth (disabled — volume flow is primary) ──────────────────────────
  use_breadth_filter: false,
  breadth_ce_min:    35.0,
  breadth_pe_min:    35.0,

  // ── RSI Filter (disabled) ────────────────────────────────────────────────
  use_rsi_filter:    false,
  rsi_period:        14,
  rsi_ce_min:        48.0,
  rsi_pe_max:        52.0,

  // ── VWAP Filter (disabled) ───────────────────────────────────────────────
  use_vwap_filter:   false,

  // ── Tick Slope (disabled) ────────────────────────────────────────────────
  use_tick_slope:    false,
  tick_slope_bars:   3,

  // ── Time Filter & Power Hours ────────────────────────────────────────────
  use_time_filter:       true,
  trade_start_hour:      9,
  trade_start_min:       20,
  trade_cutoff_hour:     15,
  trade_cutoff_min:      15,
  use_power_hours:       true,
  morning_end_hour:      11,
  morning_end_min:       45,
  afternoon_start_hour:  12,
  afternoon_start_min:   45,

  // ── Exit: Profit Target & Stop Loss (R:R ~3:1) ──────────────────────────
  profit_target_pct: 20.0,
  stop_loss_pct:     7.0,

  // ── Exit: Trailing SL ────────────────────────────────────────────────────
  trail_trigger_pct: 8.0,
  trail_pct:         4.0,

  // ── Exit: Partial Booking ────────────────────────────────────────────────
  use_partial_booking: true,
  partial_tp_pct:      10.0,

  // ── Exit: Max Hold Time (30 min for volume trades) ───────────────────────
  use_max_hold_time:   true,
  max_hold_seconds:    1800.0,

  // ── Re-entry After SL ────────────────────────────────────────────────────
  use_reentry:              true,
  reentry_cooldown_seconds: 60.0,
  reentry_qty_pct:          50.0,

  // ── Risk Controls (3-min cooldown, NIFTY options move fast) ──────────────
  cooldown_seconds:   180,
  max_trades_per_day: 0,   // 0 = unlimited
}

const DEFAULT_MARKET = {
  nifty: 22450.75, nifty_open: 22450.75, nifty_high: 22450.75, nifty_low: 22450.75,
  nifty_change_pct: 0, vix: 13.45,
  // Volume flow signals
  flow_score: 0, stocks_up: 0, stocks_down: 0,
  wtd_up_pct: 0, wtd_down_pct: 0,
  buy_pressure: 50, has_volume_data: false,
  ce_signal: false, pe_signal: false,
  // Legacy
  vol_ratio: 50, vol_spike: false,
  wtd_adv_pct: 50, raw_adv: 0, raw_dec: 0, raw_flat: 0,
  breadth_bull: false, breadth_bear: false,
  price_history: [], vol_history: [], stocks: {},
}

const DEFAULT_ALGO = {
  running: false, broker_connected: false,
  data_flowing: false, data_stale: false, data_source: 'none', last_saved_at: null,
  total_pnl: 0, trade_count: 0,
  win_count: 0, ce_count: 0, pe_count: 0, best_trade: null, worst_trade: null,
  open_ce: null, open_pe: null,
}

// Global send ref — set by useAlgoWS hook
let _wsSend = null
export const setWsSend = (fn) => { _wsSend = fn }

export const useAlgoStore = create((set, get) => ({
  // Data
  market: DEFAULT_MARKET,
  algo:   DEFAULT_ALGO,
  config: DEFAULT_CONFIG,
  trades: [],
  logs:   [],
  tips:   { scorecard: [], intraday_signals: [], swing_picks: [], top_movers: { strongest: [], weakest: [], avg_score: 50, mood: 'NEUTRAL', buy_count: 0, sell_count: 0, hold_count: 0 } },
  aiTips:   null,      // Latest AI analysis response from Claude
  aiStatus: { connected: false, model: '', has_key: false, is_calling: false, last_response: null },
  wsConnected: false,

  // Actions
  setMarket: (m) => set({ market: m }),
  setAlgo:   (a) => set({ algo: a }),
  setConfig: (c) => set({ config: c }),
  setTrades: (t) => set({ trades: t }),
  setTips:   (t) => set({ tips: t }),
  setAiTips: (t) => set({ aiTips: t }),
  setAiStatus: (s) => set({ aiStatus: s }),
  setWsConnected: (v) => set({ wsConnected: v }),

  send: (data) => {
    if (_wsSend) {
      _wsSend(data)
    } else {
      console.warn('WebSocket send unavailable — not connected', data)
    }
  },

  addLog: (msg, level = 'INFO') =>
    set((s) => ({
      logs: [...s.logs, { message: msg, level: level.toUpperCase(), ts: new Date().toISOString() }].slice(-200),
    })),

  applyServerState: (data) => {
    const updates = {}
    if (data.market) updates.market = data.market
    if (data.algo)   updates.algo   = data.algo
    if (data.config) updates.config = data.config
    if (data.trades) updates.trades = data.trades
    if (data.tips)   updates.tips   = data.tips
    set(updates)
  },
}))
