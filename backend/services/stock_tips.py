"""
Stock Tips Engine — Generates real-time recommendations for NIFTY 50 stocks.

Three categories of tips:
  1. Intraday Signals   — Buy/Sell signals based on momentum, RSI, VWAP, breadth
  2. Swing/Positional   — Daily picks with target & stop-loss (1-5 day horizon)
  3. Strength Scorecard — All 50 stocks scored & ranked with BUY/SELL/HOLD

Data source: the StrategyEngine's live market state (stock prices, directions,
NIFTY level, VIX, breadth, RSI, VWAP).
"""
import logging
import math
from collections import deque
from typing import Dict, List, Optional

from services.nifty50 import NIFTY50, SYM_TO_WT, TOP10_SYMS
from services.nifty50_fundamentals import get_fundamentals

logger = logging.getLogger(__name__)


# ─── Per-stock tick history for individual RSI computation ────────────────────
_stock_history: Dict[str, deque] = {s["sym"]: deque(maxlen=50) for s in NIFTY50}


def _stock_rsi(sym: str, period: int = 14) -> float:
    """RSI for an individual stock based on its tick history."""
    hist = list(_stock_history[sym])
    if len(hist) < period + 1:
        return 50.0
    changes = [hist[i] - hist[i - 1] for i in range(1, len(hist))]
    last_n = changes[-period:]
    gains = sum(c for c in last_n if c > 0)
    losses = sum(-c for c in last_n if c < 0)
    avg_gain = gains / period
    avg_loss = losses / period
    if avg_loss == 0:
        return 100.0 if avg_gain > 0 else 50.0
    rs = avg_gain / avg_loss
    return round(100.0 - (100.0 / (1.0 + rs)), 2)


def _stock_ema(sym: str, span: int = 10) -> Optional[float]:
    """Short-EMA of stock price ticks."""
    hist = list(_stock_history[sym])
    if len(hist) < 2:
        return None
    window = hist[-span:] if len(hist) >= span else hist
    alpha = 2.0 / (len(window) + 1)
    ema = window[0]
    for p in window[1:]:
        ema = ema * (1 - alpha) + p * alpha
    return ema


def _stock_tick_slope(sym: str, n: int = 3) -> int:
    """
    +1 ascending, -1 descending, 0 mixed (last n ticks).
    """
    hist = list(_stock_history[sym])
    if len(hist) < n + 1:
        return 0
    window = hist[-(n + 1):]
    if all(window[i] < window[i + 1] for i in range(n)):
        return 1
    if all(window[i] > window[i + 1] for i in range(n)):
        return -1
    return 0


def _stock_vwap(sym: str) -> Optional[float]:
    """Session VWAP = average of all ticks (equal-weight)."""
    hist = list(_stock_history[sym])
    if not hist:
        return None
    return sum(hist) / len(hist)


def update_stock_history(stock_prices: Dict[str, float]):
    """Call on every tick batch to grow per-stock history."""
    for sym, price in stock_prices.items():
        if sym in _stock_history and price > 0:
            _stock_history[sym].append(price)


def generate_tips(engine) -> dict:
    """
    Generate all three tip categories from current engine state.
    Returns a dict ready for WebSocket broadcast.
    """
    update_stock_history(engine.stock_prices)

    scorecard = _build_scorecard(engine)
    intraday = _build_intraday_signals(scorecard, engine)
    swing = _build_swing_picks(scorecard, engine)
    top_movers = _build_top_movers(scorecard)

    return {
        "scorecard": scorecard,          # all 50 stocks with scores
        "intraday_signals": intraday,    # top real-time buy/sell signals
        "swing_picks": swing,            # daily swing trade candidates
        "top_movers": top_movers,        # strongest/weakest stocks summary
    }


def _build_scorecard(engine) -> List[dict]:
    """
    Score every NIFTY 50 stock on multiple technical factors:
      - Trend direction (from engine)
      - RSI (per-stock)
      - Price vs EMA (above/below)
      - Price vs VWAP (above/below)
      - Tick slope (momentum confirmation)
      - Day change %

    Each factor contributes to a composite score (0-100).
    Score > 65 = BUY, < 35 = SELL, else HOLD.
    """
    results = []
    for s in NIFTY50:
        sym = s["sym"]
        ltp = engine.stock_prices.get(sym, 0)
        base = engine._day_open.get(sym) or engine.stock_prev.get(sym, ltp)
        day_chg_pct = round((ltp - base) / base * 100, 2) if base > 0 else 0.0
        direction = engine.stock_dir.get(sym, "flat")

        rsi = _stock_rsi(sym)
        ema = _stock_ema(sym)
        vwap = _stock_vwap(sym)
        slope = _stock_tick_slope(sym)

        # ── Composite Score (0-100) ──────────────────────────────────────────
        score = 50.0  # start neutral

        # Trend direction: +15 / -15
        if direction == "up":
            score += 15
        elif direction == "down":
            score -= 15

        # RSI factor: scale from -15 to +15 based on RSI
        # RSI 50 → 0, RSI 70+ → +15, RSI 30- → -15
        rsi_contrib = max(-15, min(15, (rsi - 50) * 0.75))
        score += rsi_contrib

        # EMA factor: +10 / -10
        if ema is not None:
            if ltp > ema:
                score += 10
            elif ltp < ema:
                score -= 10

        # VWAP factor: +10 / -10
        if vwap is not None:
            if ltp > vwap:
                score += 10
            elif ltp < vwap:
                score -= 10

        # Tick slope: +8 / -8
        score += slope * 8

        # Day change momentum: clamp contribution to ±12
        chg_contrib = max(-12, min(12, day_chg_pct * 4))
        score += chg_contrib

        # Clamp final score
        score = max(0, min(100, round(score, 1)))

        # Recommendation
        if score >= 65:
            recommendation = "BUY"
        elif score <= 35:
            recommendation = "SELL"
        else:
            recommendation = "HOLD"

        # Signal strength
        if score >= 80 or score <= 20:
            strength = "STRONG"
        elif score >= 65 or score <= 35:
            strength = "MODERATE"
        else:
            strength = "NEUTRAL"

        # Target and stop-loss (based on current price and volatility proxy)
        atr_proxy = abs(day_chg_pct) * ltp / 100 if day_chg_pct != 0 else ltp * 0.015
        atr_proxy = max(atr_proxy, ltp * 0.005)  # minimum 0.5%

        if recommendation == "BUY":
            target = round(ltp + atr_proxy * 2.5, 2)
            stop_loss = round(ltp - atr_proxy * 1.5, 2)
            # Entry range: slightly below LTP to LTP (buy on dip)
            entry_low = round(ltp - atr_proxy * 0.3, 2)
            entry_high = round(ltp + atr_proxy * 0.2, 2)
        elif recommendation == "SELL":
            target = round(ltp - atr_proxy * 2.5, 2)
            stop_loss = round(ltp + atr_proxy * 1.5, 2)
            # Entry range: LTP to slightly above (sell on rally)
            entry_low = round(ltp - atr_proxy * 0.2, 2)
            entry_high = round(ltp + atr_proxy * 0.3, 2)
        else:
            target = round(ltp, 2)
            stop_loss = round(ltp, 2)
            entry_low = round(ltp, 2)
            entry_high = round(ltp, 2)

        # Compute profit % and SL %
        entry_mid = (entry_low + entry_high) / 2 if entry_low and entry_high else ltp
        target_pct = round(abs(target - entry_mid) / entry_mid * 100, 2) if entry_mid > 0 else 0.0
        sl_pct = round(abs(stop_loss - entry_mid) / entry_mid * 100, 2) if entry_mid > 0 else 0.0
        # Risk:Reward ratio
        rr_ratio = round(target_pct / sl_pct, 2) if sl_pct > 0 else 0.0

        # ── Fundamentals ──────────────────────────────────────────────────
        fund = get_fundamentals(sym)

        # ── Alert Badges ─────────────────────────────────────────────────
        # Compute distance from key levels
        alerts = []
        if recommendation == "BUY":
            dist_to_target = ((target - ltp) / ltp * 100) if ltp > 0 else 0
            dist_to_sl = ((ltp - stop_loss) / ltp * 100) if ltp > 0 else 0
            if dist_to_target < 0.5:
                alerts.append("TARGET_HIT")
            elif dist_to_target < 1.5:
                alerts.append("NEAR_TARGET")
            if dist_to_sl < 0.5:
                alerts.append("SL_HIT")
            elif dist_to_sl < 1.5:
                alerts.append("NEAR_SL")
        elif recommendation == "SELL":
            dist_to_target = ((ltp - target) / ltp * 100) if ltp > 0 else 0
            dist_to_sl = ((stop_loss - ltp) / ltp * 100) if ltp > 0 else 0
            if dist_to_target < 0.5:
                alerts.append("TARGET_HIT")
            elif dist_to_target < 1.5:
                alerts.append("NEAR_TARGET")
            if dist_to_sl < 0.5:
                alerts.append("SL_HIT")
            elif dist_to_sl < 1.5:
                alerts.append("NEAR_SL")

        # Breakout detection: above 52W high or below 52W low
        h52 = fund.get("high_52w", 0)
        l52 = fund.get("low_52w", 0)
        if h52 > 0 and ltp >= h52 * 0.98:
            alerts.append("52W_HIGH")
        if l52 > 0 and ltp <= l52 * 1.02:
            alerts.append("52W_LOW")

        # Momentum alerts
        if day_chg_pct > 3.0:
            alerts.append("BREAKOUT")
        elif day_chg_pct < -3.0:
            alerts.append("BREAKDOWN")
        if rsi > 70:
            alerts.append("OVERBOUGHT")
        elif rsi < 30:
            alerts.append("OVERSOLD")

        # Distance from entry/target/SL as percentage
        entry_mid = (entry_low + entry_high) / 2 if entry_low and entry_high else ltp
        dist_from_entry = round((ltp - entry_mid) / entry_mid * 100, 2) if entry_mid > 0 else 0
        dist_from_target = round((target - ltp) / ltp * 100, 2) if ltp > 0 else 0
        dist_from_sl = round((ltp - stop_loss) / ltp * 100, 2) if ltp > 0 else 0

        results.append({
            "sym": sym,
            "name": s["name"],
            "wt": s["wt"],
            "ltp": round(ltp, 2),
            "day_chg_pct": day_chg_pct,
            "direction": direction,
            "rsi": rsi,
            "above_ema": ltp > ema if ema else None,
            "above_vwap": ltp > vwap if vwap else None,
            "slope": slope,
            "score": score,
            "recommendation": recommendation,
            "strength": strength,
            "target": target,
            "stop_loss": stop_loss,
            "entry_low": entry_low,
            "entry_high": entry_high,
            "target_pct": target_pct,
            "sl_pct": sl_pct,
            "rr_ratio": rr_ratio,
            "top10": sym in TOP10_SYMS,
            # Fundamentals
            "sector": fund.get("sector", "—"),
            "pe_ratio": fund.get("pe_ratio"),
            "pb_ratio": fund.get("pb_ratio"),
            "market_cap_cr": fund.get("market_cap_cr"),
            "div_yield": fund.get("div_yield"),
            "eps": fund.get("eps"),
            "high_52w": fund.get("high_52w"),
            "low_52w": fund.get("low_52w"),
            "book_value": fund.get("book_value"),
            "next_earnings": fund.get("next_earnings", "—"),
            # Live alerts & distances
            "alerts": alerts,
            "dist_from_entry": dist_from_entry,
            "dist_from_target": dist_from_target,
            "dist_from_sl": dist_from_sl,
        })

    # Sort by score descending
    results.sort(key=lambda x: -x["score"])
    return results


def _build_intraday_signals(scorecard: List[dict], engine) -> List[dict]:
    """
    Extract actionable intraday signals: stocks with STRONG BUY or STRONG SELL,
    filtered by favorable market conditions.
    """
    signals = []
    vix = engine.vix
    breadth_pct = engine.wtd_adv_pct

    for stock in scorecard:
        if stock["strength"] != "STRONG":
            continue

        # Market context validation
        if stock["recommendation"] == "BUY":
            # Skip bullish signals if VIX too high or breadth too bearish
            if vix > 22:
                continue
            if breadth_pct < 35:
                continue
            action = "BUY"
            reason_parts = []
            if stock["rsi"] > 55:
                reason_parts.append(f"RSI {stock['rsi']:.0f} bullish")
            if stock["above_ema"]:
                reason_parts.append("Above EMA")
            if stock["above_vwap"]:
                reason_parts.append("Above VWAP")
            if stock["slope"] > 0:
                reason_parts.append("Momentum rising")
            reason = " | ".join(reason_parts) if reason_parts else "Strong bullish setup"

        elif stock["recommendation"] == "SELL":
            if vix < 10:
                continue
            if breadth_pct > 65:
                continue
            action = "SELL"
            reason_parts = []
            if stock["rsi"] < 45:
                reason_parts.append(f"RSI {stock['rsi']:.0f} bearish")
            if stock["above_ema"] == False:
                reason_parts.append("Below EMA")
            if stock["above_vwap"] == False:
                reason_parts.append("Below VWAP")
            if stock["slope"] < 0:
                reason_parts.append("Momentum falling")
            reason = " | ".join(reason_parts) if reason_parts else "Strong bearish setup"
        else:
            continue

        signals.append({
            "sym": stock["sym"],
            "name": stock["name"],
            "ltp": stock["ltp"],
            "action": action,
            "score": stock["score"],
            "target": stock["target"],
            "stop_loss": stock["stop_loss"],
            "entry_low": stock["entry_low"],
            "entry_high": stock["entry_high"],
            "target_pct": stock["target_pct"],
            "sl_pct": stock["sl_pct"],
            "rr_ratio": stock["rr_ratio"],
            "reason": reason,
            "day_chg_pct": stock["day_chg_pct"],
            "rsi": stock["rsi"],
            "top10": stock["top10"],
            # Fundamentals
            "sector": stock.get("sector", "—"),
            "pe_ratio": stock.get("pe_ratio"),
            "market_cap_cr": stock.get("market_cap_cr"),
            "div_yield": stock.get("div_yield"),
            "high_52w": stock.get("high_52w"),
            "low_52w": stock.get("low_52w"),
            "next_earnings": stock.get("next_earnings", "—"),
            # Alerts & distances
            "alerts": stock.get("alerts", []),
            "dist_from_entry": stock.get("dist_from_entry", 0),
            "dist_from_target": stock.get("dist_from_target", 0),
            "dist_from_sl": stock.get("dist_from_sl", 0),
        })

    # Sort: BUY by highest score, SELL by lowest score
    buys = sorted([s for s in signals if s["action"] == "BUY"], key=lambda x: -x["score"])
    sells = sorted([s for s in signals if s["action"] == "SELL"], key=lambda x: x["score"])
    return (buys[:5] + sells[:5])  # top 5 buys + top 5 sells


def _build_swing_picks(scorecard: List[dict], engine) -> List[dict]:
    """
    Swing/Positional picks for 1-5 day horizon.
    Select stocks with strong directional score AND favorable RSI (not overbought/oversold).
    """
    picks = []
    for stock in scorecard:
        if stock["recommendation"] == "HOLD":
            continue
        # For swing: avoid extreme RSI (overbought/oversold = likely to reverse)
        if stock["recommendation"] == "BUY" and stock["rsi"] > 75:
            continue
        if stock["recommendation"] == "SELL" and stock["rsi"] < 25:
            continue
        # Must have EMA and VWAP alignment
        if stock["above_ema"] is None:
            continue

        holding = "1-3 days"
        if stock["strength"] == "STRONG":
            holding = "3-5 days"

        picks.append({
            "sym": stock["sym"],
            "name": stock["name"],
            "ltp": stock["ltp"],
            "action": stock["recommendation"],
            "score": stock["score"],
            "target": stock["target"],
            "stop_loss": stock["stop_loss"],
            "entry_low": stock["entry_low"],
            "entry_high": stock["entry_high"],
            "target_pct": stock["target_pct"],
            "sl_pct": stock["sl_pct"],
            "rr_ratio": stock["rr_ratio"],
            "rsi": stock["rsi"],
            "day_chg_pct": stock["day_chg_pct"],
            "holding_period": holding,
            "wt": stock["wt"],
            # Fundamentals
            "sector": stock.get("sector", "—"),
            "pe_ratio": stock.get("pe_ratio"),
            "pb_ratio": stock.get("pb_ratio"),
            "market_cap_cr": stock.get("market_cap_cr"),
            "div_yield": stock.get("div_yield"),
            "high_52w": stock.get("high_52w"),
            "low_52w": stock.get("low_52w"),
            "next_earnings": stock.get("next_earnings", "—"),
            # Alerts & distances
            "alerts": stock.get("alerts", []),
            "dist_from_entry": stock.get("dist_from_entry", 0),
            "dist_from_target": stock.get("dist_from_target", 0),
            "dist_from_sl": stock.get("dist_from_sl", 0),
        })

    buys = sorted([p for p in picks if p["action"] == "BUY"], key=lambda x: -x["score"])
    sells = sorted([p for p in picks if p["action"] == "SELL"], key=lambda x: x["score"])
    return (buys[:5] + sells[:5])


def _build_top_movers(scorecard: List[dict]) -> dict:
    """
    Top 5 strongest and weakest stocks by composite score.
    """
    sorted_by_score = sorted(scorecard, key=lambda x: -x["score"])
    strongest = sorted_by_score[:5]
    weakest = sorted_by_score[-5:][::-1]  # reverse so weakest first

    # Market mood based on average score
    avg_score = sum(s["score"] for s in scorecard) / len(scorecard) if scorecard else 50
    if avg_score >= 60:
        mood = "BULLISH"
    elif avg_score <= 40:
        mood = "BEARISH"
    else:
        mood = "NEUTRAL"

    buy_count = sum(1 for s in scorecard if s["recommendation"] == "BUY")
    sell_count = sum(1 for s in scorecard if s["recommendation"] == "SELL")
    hold_count = sum(1 for s in scorecard if s["recommendation"] == "HOLD")

    return {
        "strongest": strongest,
        "weakest": weakest,
        "avg_score": round(avg_score, 1),
        "mood": mood,
        "buy_count": buy_count,
        "sell_count": sell_count,
        "hold_count": hold_count,
    }
