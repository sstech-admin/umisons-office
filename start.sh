#!/bin/bash
# Indian Algo Trader — Start Script
# Starts both the Python backend and React frontend

set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo ""
echo "  ╔══════════════════════════════════════╗"
echo "  ║   Indian Algo Trader  v3.0           ║"
echo "  ║   Triple Confirmation Strategy       ║"
echo "  ╚══════════════════════════════════════╝"
echo ""

# Check .env
if [ ! -f "$SCRIPT_DIR/backend/.env" ]; then
  echo "  ⚙  Creating .env from .env.example..."
  cp "$SCRIPT_DIR/backend/.env.example" "$SCRIPT_DIR/backend/.env"
  echo "  ✓  backend/.env created — edit it to add Upstox credentials"
fi

# Install Python dependencies
echo "  📦 Installing Python dependencies..."
cd "$SCRIPT_DIR/backend"
pip3 install -r requirements.txt -q

# Install Node dependencies
echo "  📦 Installing Node dependencies..."
cd "$SCRIPT_DIR/frontend"
if [ ! -d "node_modules" ]; then
  npm install
else
  echo "  ✓  node_modules already installed"
fi

echo ""
echo "  🚀 Starting services..."
echo ""

# Start backend in background
cd "$SCRIPT_DIR/backend"
echo "  ▶ Backend  → http://localhost:8000"
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload &
BACKEND_PID=$!

# Wait for backend to start
sleep 2

# Start frontend
cd "$SCRIPT_DIR/frontend"
echo "  ▶ Frontend → http://localhost:5173"
echo ""
npm run dev &
FRONTEND_PID=$!

echo "  ✅ Both services running!"
echo "  📊 Open http://localhost:5173 in your browser"
echo ""
echo "  Press Ctrl+C to stop all services"
echo ""

# Wait and handle Ctrl+C
trap "echo ''; echo '  Stopping services...'; kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; echo '  Done.'; exit 0" INT
wait
