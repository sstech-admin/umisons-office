"""
Indian Algo Trader — FastAPI Backend
  Run: uvicorn main:app --reload --port 8000
"""
import asyncio
import json
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from config import settings
from models import StrategyConfig
from routers import auth, strategy as strategy_router
from services.broadcast import broadcast_manager
from services.strategy_engine import engine
from services.stock_tips import generate_tips
from services.ai_tips import ai_tips_engine

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(name)s] %(levelname)s: %(message)s")
logger = logging.getLogger(__name__)


# ── Wire up engine callbacks ─────────────────────────────────────────────────
async def _on_market_update(snapshot, algo_state, trades, config):
    # Generate stock tips from current engine state
    tips_data = generate_tips(engine)
    await broadcast_manager.broadcast({
        "type": "state",
        "market": snapshot.model_dump(),
        "algo":   algo_state.model_dump(),
        "trades": [t.model_dump() for t in trades],
        "config": config.model_dump(),
        "tips":   tips_data,
    })

async def _on_log(msg: str, level: str):
    await broadcast_manager.broadcast({"type": "log", "msg": msg, "level": level})

# Attach callbacks immediately so the engine can broadcast before start()
engine.set_callbacks(_on_market_update, _on_log)

# Patch engine so auth router can call broadcast_log
async def _broadcast_log(msg, level="info"):
    await _on_log(msg, level)
engine.broadcast_log = _broadcast_log


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Indian Algo Trader backend started — waiting for Zerodha connection")
    yield
    # Cleanup
    from services.zerodha_stream import zerodha_stream
    await zerodha_stream.disconnect()


app = FastAPI(
    title="Indian Algo Trader API",
    version="3.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(strategy_router.router)


# ── WebSocket endpoint (frontend connects here) ───────────────────────────────
@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await broadcast_manager.connect(ws)
    # Send current state immediately on connect
    initial_tips = generate_tips(engine)
    await broadcast_manager.send_to(ws, {
        "type": "state",
        "market": engine.build_snapshot().model_dump(),
        "algo":   engine.build_algo_state().model_dump(),
        "trades": [t.model_dump() for t in engine.trades[:50]],
        "config": engine.config.model_dump(),
        "tips":   initial_tips,
    })
    try:
        while True:
            # Keep connection alive; handle any incoming messages from frontend
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
                # Accept both "action" and "type" keys for robustness
                action = msg.get("action") or msg.get("type")
                logger.debug(f"WS action: {action}")

                if action == "start":
                    # Apply config if provided (so slider changes take effect immediately)
                    raw_cfg = msg.get("config", {})
                    if raw_cfg:
                        engine.update_config(StrategyConfig(**raw_cfg))
                    engine.start()
                    await broadcast_manager.broadcast({
                        "type": "log",
                        "msg": f"⚡ Paper Algo STARTED — Top10≥{engine.config.top10_min_count}/10 | VIX≤{engine.config.vix_max_ce}",
                        "level": "buy",
                    })
                    await engine._broadcast()

                elif action == "stop":
                    engine.stop()
                    await broadcast_manager.broadcast({"type": "log", "msg": "⏹ Paper Algo STOPPED", "level": "warn"})
                    await engine._broadcast()

                elif action == "update_config":
                    raw_cfg = msg.get("config", {})
                    if raw_cfg:
                        engine.update_config(StrategyConfig(**raw_cfg))
                        await engine._broadcast()

                elif action == "manual_entry":
                    # Manual paper trade entry: { action, trade_type, strike, premium }
                    await engine.manual_entry(
                        trade_type=msg.get("trade_type", "CE"),
                        strike=int(msg.get("strike", round(engine.nifty / 50) * 50)),
                        premium=float(msg.get("premium", 100.0)),
                    )

                elif action == "manual_exit":
                    # Manual paper trade exit: { action, trade_type }
                    await engine.manual_exit(trade_type=msg.get("trade_type", "CE"))

                elif action == "ai_set_key":
                    # Set Claude API key: { action, api_key, model? }
                    try:
                        api_key = msg.get("api_key", "")
                        model = msg.get("model", "")
                        logger.info(f"ai_set_key called, model={model}, key_len={len(api_key)}")
                        result = ai_tips_engine.set_api_key(api_key, model)
                        logger.info(f"ai_set_key result: {result}")
                        status = ai_tips_engine.get_status()
                        logger.info(f"ai get_status: {status}")
                        resp = {
                            "type": "ai_status",
                            "connected": status.get("connected", False),
                            "model": status.get("model", ""),
                            "has_key": status.get("has_key", False),
                            "is_calling": status.get("is_calling", False),
                            "message": result.get("message", ""),
                        }
                        logger.info(f"Sending ai_status response: {resp}")
                        await broadcast_manager.send_to(ws, resp)
                        if result.get("status") == "connected":
                            await _on_log(f"🤖 Claude AI connected — {ai_tips_engine._model}", "buy")
                        elif result.get("status") == "error":
                            await _on_log(f"❌ Claude AI error: {result['message']}", "warn")
                    except Exception as ai_err:
                        logger.error(f"ai_set_key handler failed: {ai_err}", exc_info=True)
                        # Send error status so frontend knows what happened
                        try:
                            await broadcast_manager.send_to(ws, {
                                "type": "ai_status",
                                "connected": False,
                                "model": msg.get("model", ""),
                                "has_key": False,
                                "is_calling": False,
                                "message": f"Server error: {ai_err}",
                            })
                        except Exception:
                            pass

                elif action == "ai_set_model":
                    # Switch model: { action, model }
                    model = msg.get("model", "claude-sonnet-4-5-20241022")
                    ai_tips_engine.set_model(model)
                    s = ai_tips_engine.get_status()
                    await broadcast_manager.send_to(ws, {
                        "type": "ai_status",
                        "connected": s.get("connected", False),
                        "model": s.get("model", ""),
                        "has_key": s.get("has_key", False),
                        "is_calling": s.get("is_calling", False),
                    })
                    await _on_log(f"🤖 Claude model switched to {model}", "info")

                elif action == "ai_analyse":
                    # Request AI analysis: { action, force? }
                    try:
                        force = msg.get("force", False)
                        s = ai_tips_engine.get_status()
                        await broadcast_manager.send_to(ws, {
                            "type": "ai_status",
                            "connected": s.get("connected", False),
                            "model": s.get("model", ""),
                            "has_key": s.get("has_key", False),
                            "is_calling": True,
                            "message": "Analysing market data with Claude AI...",
                        })
                        result = await ai_tips_engine.analyse_market(engine, force=force)
                        s2 = ai_tips_engine.get_status()
                        await broadcast_manager.broadcast({
                            "type": "ai_tips",
                            "data": result,
                            "connected": s2.get("connected", False),
                            "model": s2.get("model", ""),
                            "has_key": s2.get("has_key", False),
                            "is_calling": False,
                        })
                        if result and not result.get("error"):
                            await _on_log("🤖 AI analysis complete — new tips available", "buy")
                        elif result and result.get("error"):
                            await _on_log(f"❌ AI analysis error: {result['error']}", "warn")
                    except Exception as ai_err:
                        logger.error(f"ai_analyse handler failed: {ai_err}", exc_info=True)
                        await broadcast_manager.send_to(ws, {
                            "type": "ai_status",
                            "connected": True, "model": "", "has_key": True, "is_calling": False,
                            "message": f"Analysis error: {ai_err}",
                        })

                elif action == "ai_status":
                    # Get current AI status
                    s = ai_tips_engine.get_status()
                    await broadcast_manager.send_to(ws, {
                        "type": "ai_status",
                        "connected": s.get("connected", False),
                        "model": s.get("model", ""),
                        "has_key": s.get("has_key", False),
                        "is_calling": s.get("is_calling", False),
                    })

                elif action == "ai_disconnect":
                    # Disconnect Claude API
                    ai_tips_engine.set_api_key("")
                    disc_status = ai_tips_engine.get_status()
                    await broadcast_manager.send_to(ws, {
                        "type": "ai_status",
                        "connected": disc_status.get("connected", False),
                        "model": disc_status.get("model", ""),
                        "has_key": disc_status.get("has_key", False),
                        "is_calling": disc_status.get("is_calling", False),
                    })
                    await _on_log("🤖 Claude AI disconnected", "warn")

                elif action == "ping":
                    await broadcast_manager.send_to(ws, {"type": "pong"})

            except Exception as e:
                logger.warning(f"WS message error ({action if 'action' in dir() else '?'}): {e}", exc_info=True)
    except WebSocketDisconnect:
        broadcast_manager.disconnect(ws)


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "algo_running": engine.running,
        "broker_connected": engine.live_mode,
        "frontend_clients": broadcast_manager.client_count,
    }


# ── REST API endpoints for AI Tips (fallback when WS message fails) ──────────
from pydantic import BaseModel

class AIKeyRequest(BaseModel):
    api_key: str
    model: str = ""

@app.post("/api/ai/set-key")
async def api_ai_set_key(req: AIKeyRequest):
    """REST endpoint to set Claude API key — fallback for WS."""
    logger.info(f"REST ai/set-key called, model={req.model}, key_len={len(req.api_key)}")
    result = ai_tips_engine.set_api_key(req.api_key, req.model)
    logger.info(f"REST ai/set-key result: {result}")
    status = ai_tips_engine.get_status()
    # Also broadcast so all WS clients get the update
    await broadcast_manager.broadcast({
        "type": "ai_status",
        "connected": status.get("connected", False),
        "model": status.get("model", ""),
        "has_key": status.get("has_key", False),
        "is_calling": status.get("is_calling", False),
        "message": result.get("message", ""),
    })
    return {
        "status": result.get("status", "error"),
        "connected": status.get("connected", False),
        "model": status.get("model", ""),
        "has_key": status.get("has_key", False),
        "message": result.get("message", ""),
    }

@app.get("/api/ai/status")
async def api_ai_status():
    """REST endpoint to get AI status."""
    status = ai_tips_engine.get_status()
    return status

class AIModelRequest(BaseModel):
    model: str

@app.post("/api/ai/set-model")
async def api_ai_set_model(req: AIModelRequest):
    """REST endpoint to switch Claude model."""
    logger.info(f"REST ai/set-model called, model={req.model}")
    ai_tips_engine.set_model(req.model)
    status = ai_tips_engine.get_status()
    await broadcast_manager.broadcast({
        "type": "ai_status",
        "connected": status.get("connected", False),
        "model": status.get("model", ""),
        "has_key": status.get("has_key", False),
        "is_calling": status.get("is_calling", False),
        "message": f"Model switched to {req.model}",
    })
    return status

class AIAnalyseRequest(BaseModel):
    force: bool = False

@app.post("/api/ai/analyse")
async def api_ai_analyse(req: AIAnalyseRequest):
    """REST endpoint to trigger AI analysis — returns the full result."""
    logger.info(f"REST ai/analyse called, force={req.force}")
    if not ai_tips_engine.is_connected:
        return {"error": "Claude API not connected. Please set your API key."}

    # Broadcast "is_calling" status to all WS clients
    await broadcast_manager.broadcast({
        "type": "ai_status",
        "connected": True,
        "model": ai_tips_engine._model,
        "has_key": True,
        "is_calling": True,
        "message": "Analysing market data with Claude AI...",
    })

    try:
        result = await ai_tips_engine.analyse_market(engine, force=req.force)
        s = ai_tips_engine.get_status()
        # Broadcast result to all WS clients too
        await broadcast_manager.broadcast({
            "type": "ai_tips",
            "data": result,
            "connected": s.get("connected", False),
            "model": s.get("model", ""),
            "has_key": s.get("has_key", False),
            "is_calling": False,
        })
        if result and not result.get("error"):
            await broadcast_manager.broadcast({
                "type": "log", "msg": "🤖 AI analysis complete — new tips available", "level": "buy",
            })
        return {"status": "ok", "data": result}
    except Exception as e:
        logger.error(f"REST ai/analyse failed: {e}", exc_info=True)
        await broadcast_manager.broadcast({
            "type": "ai_status",
            "connected": True, "model": ai_tips_engine._model,
            "has_key": True, "is_calling": False,
            "message": f"Analysis error: {e}",
        })
        return {"error": str(e)}

@app.post("/api/ai/disconnect")
async def api_ai_disconnect():
    """REST endpoint to disconnect Claude API."""
    ai_tips_engine.set_api_key("")
    status = ai_tips_engine.get_status()
    await broadcast_manager.broadcast({
        "type": "ai_status",
        "connected": False,
        "model": status.get("model", ""),
        "has_key": False,
        "is_calling": False,
        "message": "Disconnected",
    })
    return status
