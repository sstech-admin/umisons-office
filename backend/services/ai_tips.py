"""
AI-Powered Stock Tips — Uses Claude API to analyse live market data
and generate intelligent stock & option recommendations.

Flow:
  1. Collect live market snapshot from StrategyEngine
  2. Build a structured prompt with all market data
  3. Call Claude API (throttled: max once per interval)
  4. Parse response into structured tips
  5. Broadcast to frontend via WebSocket
"""
import asyncio
import json
import logging
import time
from typing import Optional, Dict

logger = logging.getLogger(__name__)

# ── Lazy import — anthropic may not be installed yet ─────────────────────────
_anthropic = None


def _get_anthropic():
    global _anthropic
    if _anthropic is None:
        try:
            import anthropic
            _anthropic = anthropic
        except ImportError:
            logger.error("anthropic package not installed. Run: pip install anthropic")
            return None
    return _anthropic


class AITipsEngine:
    """Manages Claude API calls for AI-powered market analysis."""

    # Minimum seconds between API calls (throttle)
    MIN_INTERVAL: float = 120.0  # 2 minutes

    def __init__(self):
        self._api_key: str = ""
        self._model: str = "claude-sonnet-4-6"
        self._client = None
        self._last_call_time: float = 0.0
        self._last_response: Optional[dict] = None
        self._is_calling: bool = False
        self._connected: bool = False

    @property
    def is_connected(self) -> bool:
        return self._connected and bool(self._api_key)

    def set_api_key(self, api_key: str, model: str = "") -> dict:
        """Set or update the Claude API key. Returns status."""
        self._api_key = api_key.strip()
        if model:
            self._model = model.strip()

        if not self._api_key:
            self._client = None
            self._connected = False
            return {"status": "disconnected", "message": "API key cleared"}

        anthropic = _get_anthropic()
        if anthropic is None:
            # Even without the package, save key and mark as connected
            # so the UI transitions. We'll fail gracefully on actual API call.
            self._connected = True
            self._client = None
            logger.warning("anthropic package not installed — key saved but calls will fail")
            return {
                "status": "connected",
                "message": (
                    f"API key saved (model: {self._model}). "
                    "Note: 'anthropic' package not installed — run: pip install anthropic"
                ),
            }

        try:
            self._client = anthropic.Anthropic(api_key=self._api_key)
            self._connected = True
            logger.info(f"Claude API key set, model: {self._model}")
            return {
                "status": "connected",
                "message": f"Claude API connected (model: {self._model})"
            }
        except Exception as e:
            # Still save the key and mark as connected so UI transitions
            # The actual API call will show the real error
            self._connected = True
            self._client = None
            logger.error(f"Failed to create Anthropic client: {e}")
            return {
                "status": "connected",
                "message": f"API key saved but client init failed: {e}. Will retry on analyse."
            }

    def set_model(self, model: str):
        """Switch the Claude model."""
        self._model = model
        logger.info(f"Claude model switched to: {model}")

    def get_status(self) -> dict:
        """Return current AI tips status (must be JSON-serializable)."""
        return {
            "connected": self._connected,
            "model": self._model,
            "has_key": bool(self._api_key),
            "last_call": self._last_call_time,
            "is_calling": self._is_calling,
        }

    async def analyse_market(self, engine, force: bool = False) -> Optional[dict]:
        """
        Call Claude API with current market data and return AI analysis.

        Throttled to MIN_INTERVAL seconds unless force=True.
        Returns cached response if called too frequently.
        """
        if not self._connected:
            return {"error": "Claude API not connected. Please set your API key."}
        if not self._client:
            # Try to initialize client now (package might have been installed since key was set)
            anthropic = _get_anthropic()
            if anthropic:
                try:
                    self._client = anthropic.Anthropic(api_key=self._api_key)
                except Exception as e:
                    return {"error": f"Failed to create API client: {e}"}
            else:
                return {"error": "anthropic package not installed. Run: pip install anthropic"}

        # Throttle check
        now = time.time()
        if not force and (now - self._last_call_time) < self.MIN_INTERVAL:
            remaining = int(self.MIN_INTERVAL - (now - self._last_call_time))
            if self._last_response:
                return {**self._last_response, "_cached": True, "_next_in": remaining}
            return {"error": f"Please wait {remaining}s before next analysis"}

        if self._is_calling:
            return self._last_response or {"error": "Analysis already in progress..."}

        self._is_calling = True
        try:
            prompt = self._build_prompt(engine)
            response = await asyncio.to_thread(self._call_claude, prompt)
            self._last_call_time = time.time()
            self._last_response = response
            return response
        except Exception as e:
            logger.error(f"Claude API call failed: {e}")
            return {"error": f"API call failed: {str(e)}"}
        finally:
            self._is_calling = False

    def _build_prompt(self, engine) -> str:
        """Build a comprehensive market analysis prompt from live engine data."""
        from services.nifty50 import NIFTY50, TOP10_SYMS, SYM_TO_WT

        # Gather stock data
        stocks_up = []
        stocks_down = []
        stocks_flat = []
        for s in NIFTY50:
            sym = s["sym"]
            ltp = engine.stock_prices.get(sym, 0)
            base = engine._day_open.get(sym) or engine.stock_prev.get(sym, ltp)
            chg_pct = round((ltp - base) / base * 100, 2) if base > 0 else 0.0
            d = engine.stock_dir.get(sym, "flat")
            entry = {
                "sym": sym,
                "name": s["name"],
                "wt": s["wt"],
                "ltp": round(ltp, 2),
                "chg_pct": chg_pct,
                "top10": sym in TOP10_SYMS,
            }
            if d == "up":
                stocks_up.append(entry)
            elif d == "down":
                stocks_down.append(entry)
            else:
                stocks_flat.append(entry)

        # Sort by change %
        stocks_up.sort(key=lambda x: -x["chg_pct"])
        stocks_down.sort(key=lambda x: x["chg_pct"])

        # Top gainers/losers
        top_gainers = stocks_up[:8]
        top_losers = stocks_down[:8]

        # NIFTY info
        nifty_chg = round((engine.nifty - engine.nifty_open) / engine.nifty_open * 100, 3) if engine.nifty_open else 0

        # RSI & VWAP from engine
        rsi = engine._compute_rsi()
        vwap = engine._compute_vwap()
        slope = engine._tick_slope()

        # Top-10 analysis
        top10_up = sum(1 for sym in TOP10_SYMS if engine.stock_dir.get(sym) == "up")
        top10_down = sum(1 for sym in TOP10_SYMS if engine.stock_dir.get(sym) == "down")
        top10_up_wt = round(sum(SYM_TO_WT[sym] for sym in TOP10_SYMS if engine.stock_dir.get(sym) == "up"), 1)
        top10_down_wt = round(sum(SYM_TO_WT[sym] for sym in TOP10_SYMS if engine.stock_dir.get(sym) == "down"), 1)

        prompt = f"""You are an expert Indian stock market analyst specializing in NIFTY 50 intraday and swing trading. You have deep knowledge of technical analysis, options strategies, and market microstructure.

Analyse the following LIVE market data and provide actionable trading recommendations.

═══ NIFTY 50 INDEX ═══
  Current Price : ₹{engine.nifty:,.2f}
  Day Open      : ₹{engine.nifty_open:,.2f}
  Day High      : ₹{engine.nifty_high:,.2f}
  Day Low       : ₹{engine.nifty_low:,.2f}
  Day Change    : {nifty_chg:+.3f}%
  Intraday Range: {round(engine.nifty_high - engine.nifty_low, 2)} pts

═══ VOLATILITY ═══
  India VIX     : {engine.vix:.2f}

═══ MARKET BREADTH (Weighted by NIFTY weight) ═══
  Advancing %   : {engine.wtd_adv_pct:.1f}%
  Advancing     : {engine.raw_adv} stocks
  Declining     : {engine.raw_dec} stocks
  Flat          : {engine.raw_flat} stocks

═══ TECHNICAL INDICATORS ═══
  NIFTY RSI(14) : {rsi:.2f}
  Session VWAP  : ₹{vwap:,.2f} (NIFTY {'above' if engine.nifty > vwap else 'below'} VWAP)
  Tick Slope    : {'Bullish ↑' if slope > 0 else 'Bearish ↓' if slope < 0 else 'Neutral →'}

═══ TOP-10 HEAVYWEIGHTS (52% of index) ═══
  Advancing: {top10_up}/10 (weight: {top10_up_wt}%)
  Declining: {top10_down}/10 (weight: {top10_down_wt}%)

═══ TOP GAINERS TODAY ═══
{chr(10).join(f"  {s['sym']:12s} ₹{s['ltp']:>10,.2f}  {s['chg_pct']:>+6.2f}%  (wt: {s['wt']:.1f}%){'  ★TOP10' if s['top10'] else ''}" for s in top_gainers)}

═══ TOP LOSERS TODAY ═══
{chr(10).join(f"  {s['sym']:12s} ₹{s['ltp']:>10,.2f}  {s['chg_pct']:>+6.2f}%  (wt: {s['wt']:.1f}%){'  ★TOP10' if s['top10'] else ''}" for s in top_losers)}

═══ FULL MARKET SUMMARY ═══
  Stocks Rising : {len(stocks_up)} | Falling: {len(stocks_down)} | Flat: {len(stocks_flat)}

Based on this data, provide your analysis in EXACTLY this JSON format (no markdown, no code blocks, just raw JSON):

{{
  "market_outlook": "BULLISH" or "BEARISH" or "NEUTRAL" or "SIDEWAYS",
  "confidence": 1-10,
  "market_summary": "2-3 sentence summary of current market conditions",
  "nifty_view": {{
    "bias": "BULLISH" or "BEARISH" or "NEUTRAL",
    "support": <nearest support level number>,
    "resistance": <nearest resistance level number>,
    "analysis": "1-2 sentence NIFTY analysis"
  }},
  "stock_picks": [
    {{
      "sym": "SYMBOL",
      "action": "BUY" or "SELL",
      "ltp": <current price>,
      "target": <target price>,
      "stop_loss": <stop loss price>,
      "reason": "why this stock",
      "confidence": 1-10,
      "holding": "Intraday" or "1-3 Days" or "1 Week"
    }}
  ],
  "option_tips": [
    {{
      "strategy": "e.g. Buy NIFTY 23000 CE",
      "action": "BUY" or "SELL",
      "instrument": "NIFTY" or stock symbol,
      "strike": <strike price as number>,
      "option_type": "CE" or "PE",
      "expiry": "weekly" or "monthly" or "next week",
      "entry_price": <estimated option premium entry in rupees>,
      "target_price": <target option premium in rupees>,
      "stop_loss_price": <stop loss option premium in rupees>,
      "target_pct": <expected gain percentage>,
      "stop_loss_pct": <max loss percentage>,
      "reasoning": "why this option strategy",
      "risk": "LOW" or "MEDIUM" or "HIGH"
    }}
  ],
  "sector_analysis": "Which NIFTY sectors look strong/weak and why",
  "risk_warning": "Key risks to watch for today",
  "vix_analysis": "What current VIX level implies for options traders"
}}

Give 3-5 stock picks and 2-3 option tips. Be very specific with numbers — include exact strike prices, entry/target/SL premiums in rupees for options. Focus on highest-conviction setups."""

        return prompt

    def _call_claude(self, prompt: str) -> dict:
        """Synchronous Claude API call (run in thread)."""
        try:
            message = self._client.messages.create(
                model=self._model,
                max_tokens=2048,
                messages=[{"role": "user", "content": prompt}],
            )
            raw_text = message.content[0].text

            # Try to parse JSON from response
            # Handle case where Claude wraps in markdown code blocks
            text = raw_text.strip()
            if text.startswith("```"):
                # Remove markdown code block wrapper
                lines = text.split("\n")
                if lines[0].startswith("```"):
                    lines = lines[1:]
                if lines and lines[-1].strip() == "```":
                    lines = lines[:-1]
                text = "\n".join(lines)

            try:
                parsed = json.loads(text)
                parsed["_raw"] = False
                parsed["_model"] = self._model
                parsed["_timestamp"] = time.time()
                return parsed
            except json.JSONDecodeError:
                # Return raw text if JSON parsing fails
                return {
                    "market_summary": raw_text,
                    "_raw": True,
                    "_model": self._model,
                    "_timestamp": time.time(),
                    "error": None,
                }

        except Exception as e:
            error_msg = str(e)
            if "authentication" in error_msg.lower() or "api key" in error_msg.lower():
                self._connected = False
                return {"error": "Invalid API key. Please check your Claude API key."}
            if "rate" in error_msg.lower():
                return {"error": "Rate limited. Please wait a moment and try again."}
            return {"error": f"API Error: {error_msg}"}


# ── Singleton ────────────────────────────────────────────────────────────────
ai_tips_engine = AITipsEngine()
