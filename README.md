# Indian Algo Trader v3.0

A full-stack algorithmic trading dashboard for NIFTY 50 options using a **Triple Confirmation Strategy** — Volume Spike + Weighted Stock Breadth + India VIX filter.

## Quick Start

```bash
chmod +x start.sh
./start.sh
```

Then open **http://localhost:5173** in your browser.

---

## Architecture

```
Indian Algo Trader/
├── backend/              Python FastAPI backend
│   ├── main.py           App entry point, WebSocket /ws
│   ├── config.py         Settings (reads .env)
│   ├── models.py         Pydantic data models
│   ├── routers/
│   │   ├── auth.py       Upstox OAuth + connect endpoints
│   │   └── strategy.py   Start/stop/config endpoints
│   └── services/
│       ├── nifty50.py         50 stocks, weights, instrument keys
│       ├── strategy_engine.py Core algo logic
│       ├── upstox_stream.py   Upstox v3 WebSocket client
│       └── broadcast.py       Frontend broadcast manager
└── frontend/             React + Vite frontend
    └── src/
        ├── App.jsx               Main layout with tabs
        ├── store/algoStore.js    Zustand state
        ├── hooks/useAlgoWS.js    Auto-reconnect WebSocket
        └── components/           All UI panels
```

---

## Strategy

### Triple Confirmation — All 3 must align

| Signal | CE (Call) | PE (Put) |
|--------|-----------|----------|
| **Volume** | Current vol > 150% of 20-period avg | Same |
| **Breadth** | >60% of NIFTY weight advancing | >60% of NIFTY weight declining |
| **VIX** | VIX < 18 (low fear) | VIX 14–28 (moderate-high fear) |

### Why Weighted Breadth?
Stocks move **before** the index. NIFTY 50 breadth is calculated using actual index weights — Reliance (10.17%) counts 20x more than Max Healthcare (0.51%). This gives an index-accurate leading signal.

### Exit Logic
- **Stop Loss**: configurable % from entry (default 20%)
- **Target**: configurable % from entry (default 40%)
- **Breadth Reversal**: if the breadth that triggered entry reverses, exit immediately

---

## Setup

### 1. Backend

```bash
cd backend
cp .env.example .env
# Edit .env — add Upstox credentials if using live data
pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

### 3. Upstox Live Feed (optional)

1. Login at https://login.upstox.com
2. Go to **My Account → API** → Create an app
3. Copy your **Access Token** (resets at 3:30 AM IST daily)
4. In the dashboard, click **"Connect Upstox"** → paste token

Without Upstox, the system runs in **simulation mode** with realistic NIFTY price movements.

---

## Environment Variables

```env
# backend/.env
UPSTOX_API_KEY=your_api_key
UPSTOX_API_SECRET=your_secret
UPSTOX_REDIRECT_URI=http://localhost:8000/api/auth/callback

# Strategy defaults (all configurable from UI)
VOL_THRESHOLD=150
BREADTH_BULL_THRESHOLD=60
BREADTH_BEAR_THRESHOLD=60
VIX_MAX_CE=18.0
VIX_MIN_PE=14.0
SL_PCT=20.0
TARGET_PCT=40.0
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/strategy/state` | Full strategy state |
| `POST` | `/api/strategy/start` | Start algo |
| `POST` | `/api/strategy/stop` | Stop algo |
| `PUT` | `/api/strategy/config` | Update config |
| `POST` | `/api/auth/connect` | Connect Upstox live feed |
| `POST` | `/api/auth/disconnect` | Disconnect live feed |
| `WS` | `/ws` | Real-time state broadcast |

---

## WebSocket Protocol

The backend broadcasts JSON messages every second:

```json
// State update
{
  "type": "state",
  "market": { "nifty": 22450.5, "vix": 14.2, "vol_ratio": 165, "vol_spike": true, ... },
  "algo": { "running": true, "total_pnl": 1250, "open_ce": null, "open_pe": {...} },
  "config": { "vol_threshold": 150, ... },
  "trades": [...]
}

// Log message
{ "type": "log", "msg": "CE entry: NIFTY 22500 CE @ 145.50", "level": "TRADE" }
```

---

## Tech Stack

- **Backend**: Python 3.11+, FastAPI, Uvicorn, WebSockets, httpx
- **Frontend**: React 18, Vite 5, Zustand, Recharts, Tailwind CSS
- **Data**: Upstox v3 WebSocket API (binary Protobuf decoded to JSON)

---

*Built for educational/research purposes. Always paper trade first. Past performance does not guarantee future results.*
