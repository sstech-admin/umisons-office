import { useState } from 'react'
import { useAlgoStore } from './store/algoStore'
import { useAlgoWS } from './hooks/useAlgoWS'

import NavBar from './components/NavBar'
import PriceChart from './components/PriceChart'
import VolumeChart from './components/VolumeChart'
import ConfirmPanel from './components/ConfirmPanel'
import SignalBar from './components/SignalBar'
import VIXPanel from './components/VIXPanel'
import BreadthPanel from './components/BreadthPanel'
import StockGrid from './components/StockGrid'
import OpenPositions from './components/OpenPositions'
import SessionStats from './components/SessionStats'
import TradeBook from './components/TradeBook'
import StrategyConfig from './components/StrategyConfig'
import ZerodhaModal from './components/ZerodhaModal'
import LogPanel from './components/LogPanel'
import ManualTrader from './components/ManualTrader'
import TipsSummary from './components/TipsSummary'
import StockTips from './components/StockTips'
import AITips from './components/AITips'

const TABS = ['Dashboard', 'Tips', 'AI Tips', 'Stocks', 'Trades', 'Config']

export default function App() {
  const [tab, setTab] = useState('Dashboard')
  const [showZerodha, setShowZerodha] = useState(false)
  const { algo, wsConnected } = useAlgoStore()

  // Initialize WebSocket connection (auto-reconnects)
  useAlgoWS()

  return (
    <div className="min-h-screen bg-bg text-white" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
      <NavBar />

      {/* Tabs + Zerodha button */}
      <div className="sticky top-[52px] z-40 bg-panel border-b border-border px-5 flex items-center justify-between">
        <div className="flex">
          {TABS.map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider border-b-2 transition-colors ${
                tab === t
                  ? 'border-blue-500 text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-300'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <button
          onClick={() => setShowZerodha(true)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold border transition-all my-1 ${
            algo.data_source === 'live'
              ? 'bg-green-500/15 text-green-400 border-green-500/40 hover:bg-green-500/20'
              : algo.data_source === 'ws_open'
                ? 'bg-blue-500/15 text-blue-400 border-blue-500/40 hover:bg-blue-500/20'
                : algo.data_source === 'last_close'
                  ? 'bg-yellow-500/15 text-yellow-300 border-yellow-500/40 hover:bg-yellow-500/20'
                  : 'bg-purple-500/15 text-purple-400 border-purple-500/40 hover:bg-purple-500/20'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${
            algo.data_source === 'live'       ? 'bg-green-400 animate-pulse' :
            algo.data_source === 'ws_open'    ? 'bg-blue-400'  :
            algo.data_source === 'last_close' ? 'bg-yellow-300': 'bg-purple-400'
          }`} />
          { algo.data_source === 'live'       ? 'Zerodha Live'    :
            algo.data_source === 'ws_open'    ? 'Market Closed'   :
            algo.data_source === 'last_close' ? 'Last Close'      : 'Connect Zerodha'}
        </button>
      </div>

      {/* WebSocket offline banner */}
      {!wsConnected && (
        <div className="bg-red-500/10 border-b border-red-500/30 px-5 py-2 text-center text-[10px] text-red-400 font-semibold">
          ⚠ WebSocket disconnected — Attempting to reconnect to backend...
        </div>
      )}

      <main className="px-5 py-4 max-w-[1600px] mx-auto">
        {/* ── DASHBOARD TAB ── */}
        {tab === 'Dashboard' && (
          <div className="space-y-3">
            {/* Row 1: Charts side by side */}
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <PriceChart />
              </div>
              <VolumeChart />
            </div>

            {/* Row 2: Signals + Confirmation */}
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <SignalBar />
              </div>
              <ConfirmPanel />
            </div>

            {/* Row 3: Open Positions + Manual Trader side by side */}
            <div className="grid grid-cols-2 gap-3">
              <OpenPositions />
              <ManualTrader />
            </div>

            {/* Row 4: VIX + Breadth + Session Stats */}
            <div className="grid grid-cols-3 gap-3">
              <VIXPanel />
              <BreadthPanel />
              <SessionStats />
            </div>

            {/* Row 5: Stock Tips Summary */}
            <TipsSummary />

            {/* Row 6: Log */}
            <LogPanel />
          </div>
        )}

        {/* ── TIPS TAB ── */}
        {tab === 'Tips' && <StockTips />}

        {/* ── AI TIPS TAB ── */}
        {tab === 'AI Tips' && <AITips />}

        {/* ── STOCKS TAB ── */}
        {tab === 'Stocks' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <BreadthPanel />
              <div className="col-span-2">
                <StockGrid />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <VIXPanel />
              <div className="col-span-2">
                <ConfirmPanel />
              </div>
            </div>
          </div>
        )}

        {/* ── TRADES TAB ── */}
        {tab === 'Trades' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <OpenPositions />
              </div>
              <SessionStats />
            </div>
            <ManualTrader />
            <TradeBook />
          </div>
        )}

        {/* ── CONFIG TAB ── */}
        {tab === 'Config' && (
          <div className="grid grid-cols-3 gap-3">
            <StrategyConfig />
            <div className="col-span-2 space-y-3">
              <ConfirmPanel />
              <div className="bg-card border border-border rounded-xl p-4 text-[10px] space-y-3">
                <div className="font-bold text-sm text-slate-300">About the Strategy</div>
                <div className="text-slate-400 space-y-2 leading-relaxed">
                  <p>
                    <span className="text-white font-semibold">Volume-Flow Strategy</span> — High-conviction, low-frequency. Only 2-3 trades per day, each backed by aggregate volume flow evidence across all 50 NIFTY stocks.
                  </p>
                  <p>
                    <span className="text-amber-400">Signal 1 — Volume Flow Score:</span> Combines weight-adjusted price direction of all 50 stocks (60%) with buy/sell order book pressure from Zerodha (40%). Score ranges from -100 (strong selling) to +100 (strong buying). CE needs ≥ +20, PE needs ≤ -20.
                  </p>
                  <p>
                    <span className="text-blue-400">Signal 2 — Stock Count / Weight:</span> At least 20 of 50 stocks must be moving in the same direction, OR stocks representing ≥ 55% of index weight must align. Ensures broad market participation, not just a few heavyweights.
                  </p>
                  <p>
                    <span className="text-cyan-400">Signal 3 — NIFTY EMA Trend:</span> NIFTY spot must be above (CE) or below (PE) its short exponential moving average. Confirms the index itself has started moving in the signal direction.
                  </p>
                  <p>
                    <span className="text-teal-400">Signal 4 — VIX Filter:</span> VIX must be within the configured band. CE when volatility is manageable, PE when fear is elevated but not extreme.
                  </p>
                  <p>
                    <span className="text-red-400">Risk Controls:</span> Max 3 trades/day. 10-minute cooldown between trades. One side only (CE or PE, never both). 30-minute max hold. 20% profit target, 10% stop loss, trailing SL at 4% below peak after 8% gain.
                  </p>
                  <p>
                    <span className="text-yellow-400">Exit Logic:</span> Profit target, stop-loss, and trailing SL are all configurable. Positions are also force-exited if top-10 leaders reverse direction or VIX spikes out of band — the leading indicator turning against the trade is a key exit signal.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {showZerodha && <ZerodhaModal onClose={() => setShowZerodha(false)} />}
    </div>
  )
}
