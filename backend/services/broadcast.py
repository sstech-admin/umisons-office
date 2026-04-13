"""WebSocket manager — broadcasts market updates to all connected frontend clients."""
import asyncio
import json
import logging
from typing import Set
from fastapi import WebSocket

logger = logging.getLogger(__name__)


class BroadcastManager:
    def __init__(self):
        self.clients: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.clients.add(ws)
        logger.info(f"Frontend client connected. Total: {len(self.clients)}")

    def disconnect(self, ws: WebSocket):
        self.clients.discard(ws)
        logger.info(f"Frontend client disconnected. Total: {len(self.clients)}")

    async def broadcast(self, data: dict):
        """Send JSON payload to all connected frontend clients."""
        if not self.clients:
            return
        message = json.dumps(data, default=str)
        dead = set()
        for ws in self.clients:
            try:
                await ws.send_text(message)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def send_to(self, ws: WebSocket, data: dict):
        try:
            await ws.send_text(json.dumps(data, default=str))
        except Exception as e:
            logger.warning(f"send_to failed: {e}")

    @property
    def client_count(self) -> int:
        return len(self.clients)


broadcast_manager = BroadcastManager()
