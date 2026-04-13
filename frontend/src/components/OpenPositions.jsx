import { useState, useEffect } from 'react'
import { useAlgoStore } from '../store/algoStore'

async function exitPosition(type) {
  const res = await fetch('/api/strategy/manual/exit', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ trade_type: type }),
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

function HoldTimer({ openedAt, inProfit }) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!openedAt) return
    const t0 = new Date(openedAt).getTime()
    const tick = () => setElapsed(Math.floor((Date.now() - t0) / 1000))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [openedAt])

  const maxSec = inProfit ? 3600 : 1800
  const mins = Math.floor(elapsed / 60)
  const secs = elapsed % 60
  const pct = Math.min(100, (elapsed / maxSec) * 100)

  return (
    <div className="mb-2">
      <div className="flex justify-between items-center text-[8px] mb-0.5">
        <span className="text-slate-500">
          Hold: <span className="font-mono text-slate-300">{mins}:{secs.toString().padStart(2, '0')}</span>
        </span>
        <span className={inProfit ? 'text-emerald-400' : 'text-slate-500'}>
          {inProfit ? '60 min (extended)' : '30 min'} max
        </span>
      </div>
      <div className="relative h-1 rounded-full bg-slate-800 overflow-hidden">
        <div
          className={`absolute left-0 top-0 h-full rounded-full transition-all duration-1000 ${
            pct > 80 ? 'bg-orange-500' : inProfit ? 'bg-emerald-500' : 'bg-blue-500'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function PositionCard({ pos, type, slPct, tgtPct }) {
  const [exiting, setExiting] = useState(false)
  const [err, setErr]         = useState(null)

  const handleExit = async () => {
    setExiting(true)
    setErr(null)
    try {
      await exitPosition(type)
    } catch (e) {
      setErr(e.message)
      setTimeout(() => setErr(null), 3000)
    } finally {
      setExiting(false)
    }
  }

  if (!pos) return (
    <div className="rounded-xl border border-dashed border-border p-3 flex items-center justify-center text-center">
      <div>
        <div className="text-[11px] font-bold text-slate-600">
          {type === 'CE' ? '📗' : '📕'} No {type} Position
        </div>
        <div className="text-[9px] text-slate-600 mt-0.5">Waiting for entry signal</div>
      </div>
    </div>
  )

  const isCE      = type === 'CE'
  const pnl       = pos.pnl ?? 0
  const isProfit  = pnl >= 0
  const pnlPct    = pos.entry > 0 ? ((pos.ltp - pos.entry) / pos.entry * 100) : 0
  const qty       = pos.qty ?? 65
  const lots      = Math.floor(qty / 65)
  const capital   = pos.entry * qty   // capital deployed = entry premium × qty

  const slPrice  = pos.entry * (1 - (slPct  ?? 25) / 100)
  const tgtPrice = pos.entry * (1 + (tgtPct ?? 40) / 100)
  const progress = pos.entry > 0
    ? Math.min(100, Math.max(0, ((pos.ltp - slPrice) / (tgtPrice - slPrice)) * 100))
    : 50

  return (
    <div className={`rounded-xl border p-3 ${
      isCE ? 'bg-green-500/5 border-green-500/30' : 'bg-red-500/5 border-red-500/30'
    }`}>
      <div className="flex items-start justify-between mb-2">
        <div>
          <div className="flex items-center gap-1.5">
            <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded ${
              isCE ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'
            }`}>{type}</span>
            <span className="font-bold text-[13px]">NIFTY {pos.strike}</span>
          </div>
          <div className="text-[9px] text-slate-500 mt-0.5">
            Entry: <span className="font-mono text-slate-300">₹{pos.entry?.toFixed(2)}</span>
          </div>
          {/* Lots + Capital row */}
          <div className="flex items-center gap-2 mt-1">
            <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-300 text-[8px] font-bold border border-blue-500/20">
              {lots} Lot{lots !== 1 ? 's' : ''}
            </span>
            <span className="text-[8px] text-slate-500">
              Qty: <span className="text-slate-400 font-mono">{qty}</span>
            </span>
            <span className="text-[8px] text-slate-500">
              Capital: <span className="text-amber-300 font-mono font-semibold">₹{capital.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
            </span>
          </div>
        </div>
        <div className="text-right">
          <div className={`font-black font-mono text-[16px] ${isProfit ? 'text-green-400' : 'text-red-400'}`}>
            {pnl >= 0 ? '+' : ''}₹{pnl.toFixed(0)}
          </div>
          <div className={`text-[9px] font-mono ${isProfit ? 'text-green-500' : 'text-red-500'}`}>
            {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(1)}%
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-2 text-center text-[9px]">
        <div>
          <div className="text-red-400/70">SL</div>
          <div className="font-mono text-slate-400">₹{slPrice.toFixed(0)}</div>
        </div>
        <div>
          <div className="text-slate-500">LTP</div>
          <div className="font-mono font-bold text-white">₹{pos.ltp?.toFixed(2)}</div>
        </div>
        <div>
          <div className="text-green-400/70">Target</div>
          <div className="font-mono text-slate-400">₹{tgtPrice.toFixed(0)}</div>
        </div>
      </div>

      {/* SL to Target progress bar */}
      <div className="relative h-1.5 rounded-full bg-slate-800 overflow-hidden mb-2">
        <div
          className={`absolute left-0 top-0 h-full rounded-full transition-all duration-500 ${
            isProfit ? 'bg-green-500' : 'bg-red-500'
          }`}
          style={{ width: `${progress}%` }}
        />
        <div className="absolute top-0 h-full w-0.5 bg-white/30" style={{ left: '50%' }} />
      </div>
      <div className="flex justify-between text-[7px] text-slate-600 mb-2">
        <span>SL</span><span>Entry</span><span>Target</span>
      </div>

      {/* Hold time indicator */}
      {pos.opened_at && (
        <HoldTimer openedAt={pos.opened_at} inProfit={isProfit} />
      )}

      {/* Manual Exit button */}
      {err && (
        <div className="mb-1 text-[9px] text-red-400 text-center">{err}</div>
      )}
      <button
        onClick={handleExit}
        disabled={exiting}
        className="w-full py-1 rounded-lg text-[9px] font-bold border border-orange-500/40
                   bg-orange-500/10 text-orange-400 hover:bg-orange-500/20
                   transition-all disabled:opacity-40"
      >
        {exiting ? '⏳ Exiting…' : `✕ Exit ${type} Position`}
      </button>
    </div>
  )
}

export default function OpenPositions() {
  const { algo, config } = useAlgoStore()
  const hasPositions = algo.open_ce || algo.open_pe
  const slPct  = config.stop_loss_pct  ?? 25
  const tgtPct = config.profit_target_pct ?? 40

  return (
    <div className="bg-card border border-border rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-rose-500 before:rounded">
          Open Positions
        </div>
        {hasPositions && (
          <span className="text-[9px] px-2 py-0.5 rounded-full bg-green-500/15 text-green-400 border border-green-500/30 font-semibold">
            {[algo.open_ce, algo.open_pe].filter(Boolean).length} Active
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <PositionCard pos={algo.open_ce} type="CE" slPct={slPct} tgtPct={tgtPct} />
        <PositionCard pos={algo.open_pe} type="PE" slPct={slPct} tgtPct={tgtPct} />
      </div>
    </div>
  )
}
