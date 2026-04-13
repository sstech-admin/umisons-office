"""
Persistent market state store.

Saves the last known live market snapshot to a JSON file so that
after a server restart (or when the market is closed) the dashboard
can display real "last market close" prices instead of hardcoded defaults.

Save file: backend/data/last_market_state.json
"""
import json
import logging
import os
from datetime import datetime
from typing import Optional

logger = logging.getLogger(__name__)

# Store file lives next to the backend code
_DATA_DIR  = os.path.join(os.path.dirname(__file__), "..", "data")
_STATE_FILE = os.path.join(_DATA_DIR, "last_market_state.json")


def save_market_state(engine) -> None:
    """Serialize the engine's current live state to disk."""
    try:
        os.makedirs(_DATA_DIR, exist_ok=True)
        payload = {
            "saved_at":       datetime.now().isoformat(),
            "nifty":          engine.nifty,
            "nifty_open":     engine.nifty_open,
            "nifty_high":     engine.nifty_high,
            "nifty_low":      engine.nifty_low,
            "vix":            engine.vix,
            "wtd_adv_pct":    engine.wtd_adv_pct,
            "raw_adv":        engine.raw_adv,
            "raw_dec":        engine.raw_dec,
            "raw_flat":       engine.raw_flat,
            "stock_prices":   engine.stock_prices,
            "stock_prev":     engine.stock_prev,
            "stock_dir":      engine.stock_dir,
            "price_history":  list(engine.price_history),
            "vol_history":    list(engine.vol_history),
        }
        with open(_STATE_FILE, "w") as f:
            json.dump(payload, f)
    except Exception as e:
        logger.warning(f"Could not save market state: {e}")


def load_market_state() -> Optional[dict]:
    """Load the last saved market state. Returns None if no file exists."""
    try:
        if not os.path.exists(_STATE_FILE):
            return None
        with open(_STATE_FILE) as f:
            data = json.load(f)
        logger.info(f"Loaded last market state saved at {data.get('saved_at', 'unknown')}")
        return data
    except Exception as e:
        logger.warning(f"Could not load market state: {e}")
        return None
