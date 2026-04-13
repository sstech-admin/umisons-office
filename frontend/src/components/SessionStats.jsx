import { useAlgoStore } from '../store/algoStore'
import { DataSourceBadge } from './StockGrid'

function StatBox({ label, value, sub, color = 'text-white', bg = '' }) {
  return (
    <div className={`rounded-xl border border-border p-3 text-center ${bg}`}>
      <div className="text-[8px] uppercase tracking-widest text-slate-500 mb-1">{label}</div>
      <div className={`font-black font-mono text-[18px] leading-tight ${color}`}>{value}</div>
      {sub && <div className="text-[8px] text-slate-500 mt-0.5">{sub}</div>}
    </div>
  )
}

export default function SessionStats() {
  const { algo, trades } = useAlgoStore()

  const totalPnl = algo.total_pnl ?? 0
  const wins = trades.filter(t => (t.pnl ?? 0) > 0).length
  const losses = trades.filter(t => (t.pnl ?? 0) < 0).length
  const total = trades.length
  const winRate = total > 0 ? (wins / total * 100).toFixed(0) : 0
  const avgWin = wins > 0
    ? (trades.filter(t => t.pnl > 0).reduce((s, t) => s + t.pnl, 0) / wins).toFixed(0)
    : 0
  const avgLoss = losses > 0
    ? (trades.filter(t => t.pnl < 0).reduce((s, t) => s + t.pnl, 0) / losses).toFixed(0)
    : 0
  const rrRatio = losses > 0 && avgLoss !== 0
    ? (Math.abs(avgWin) / Math.abs(avgLoss)).toFixed(2)
    : '—'

  return (
    <div className="bg-card border border-border rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-emerald-500 before:rounded">
          Session Stats
        </div>
        <DataSourceBadge source={algo.data_source} savedAt={algo.last_saved_at} />
      </div>
      <div className="grid grid-cols-3 gap-2 mb-2">
        <StatBox
          label="Today P&L"
          value={`${totalPnl >= 0 ? '+' : ''}₹${Math.abs(totalPnl).toFixed(0)}`}
          sub={`${total} trade${total !== 1 ? 's' : ''}`}
          color={totalPnl >= 0 ? 'text-green-400' : 'text-red-400'}
          bg={totalPnl >= 0 ? 'bg-green-500/5' : 'bg-red-500/5'}
        />
        <StatBox
          label="Win Rate"
          value={`${winRate}%`}
          sub={`${wins}W / ${losses}L`}
          color={Number(winRate) >= 50 ? 'text-green-400' : 'text-red-400'}
        />
        <StatBox
          label="R:R Ratio"
          value={rrRatio}
          sub={`Avg W:₹${avgWin} L:₹${Math.abs(avgLoss)}`}
          color={Number(rrRatio) >= 1.5 ? 'text-green-400' : 'text-yellow-400'}
        />
      </div>

      {/* Capital / Lots quick-view */}
      {(algo.open_ce || algo.open_pe) && (() => {
        const ceQty     = algo.open_ce?.qty ?? 65
        const peQty     = algo.open_pe?.qty ?? 65
        const ceCap     = algo.open_ce ? (algo.open_ce.entry * ceQty) : 0
        const peCap     = algo.open_pe ? (algo.open_pe.entry * peQty) : 0
        const totalCap  = ceCap + peCap
        const ceLots    = Math.floor(ceQty / 65)
        const peLots    = Math.floor(peQty / 65)
        const totalLots = (algo.open_ce ? ceLots : 0) + (algo.open_pe ? peLots : 0)
        return (
          <div className="flex items-center gap-3 mb-2 px-2 py-1.5 rounded-lg bg-blue-500/5 border border-blue-500/20">
            <div className="text-[8px] text-blue-400 uppercase tracking-wider font-semibold">Active Positions</div>
            <div className="flex items-center gap-1.5 ml-auto">
              {algo.open_ce && (
                <span className="text-[8px] bg-green-500/10 text-green-400 border border-green-500/20 rounded px-1.5 py-0.5 font-mono">
                  CE {algo.open_ce.strike} · {ceLots}L · ₹{ceCap.toLocaleString('en-IN', {maximumFractionDigits:0})}
                </span>
              )}
              {algo.open_pe && (
                <span className="text-[8px] bg-red-500/10 text-red-400 border border-red-500/20 rounded px-1.5 py-0.5 font-mono">
                  PE {algo.open_pe.strike} · {peLots}L · ₹{peCap.toLocaleString('en-IN', {maximumFractionDigits:0})}
                </span>
              )}
              <span className="text-[8px] text-amber-300 font-mono font-bold ml-1">
                Total: {totalLots}L / ₹{totalCap.toLocaleString('en-IN', {maximumFractionDigits:0})}
              </span>
            </div>
          </div>
        )
      })()}

      <div className="grid grid-cols-2 gap-2">
        <div className="bg-slate-800/40 rounded-lg p-2">
          <div className="text-[8px] uppercase tracking-wider text-slate-500 mb-1.5">Capital Usage</div>
          <div className="flex justify-between text-[9px]">
            <span className="text-slate-400">Allocated</span>
            <span className="font-mono text-slate-300">₹5,00,000</span>
          </div>
          {/* Real-time capital from open positions */}
          <div className="flex justify-between text-[9px]">
            <span className="text-slate-400">In Trade</span>
            <span className="font-mono text-blue-400">
              {(() => {
                const ceCap = algo.open_ce ? (algo.open_ce.entry * (algo.open_ce.qty ?? 65)) : 0
                const peCap = algo.open_pe ? (algo.open_pe.entry * (algo.open_pe.qty ?? 65)) : 0
                return `₹${(ceCap + peCap).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
              })()}
            </span>
          </div>
          <div className="flex justify-between text-[9px] mt-0.5">
            <span className="text-slate-400">Lots Active</span>
            <span className="font-mono text-blue-300 font-bold">
              {(algo.open_ce ? Math.floor((algo.open_ce.qty ?? 65) / 65) : 0)
               + (algo.open_pe ? Math.floor((algo.open_pe.qty ?? 65) / 65) : 0)} Lots
            </span>
          </div>
        </div>
        <div className="bg-slate-800/40 rounded-lg p-2">
          <div className="text-[8px] uppercase tracking-wider text-slate-500 mb-1.5">Strategy Status</div>
          <div className="flex justify-between text-[9px]">
            <span className="text-slate-400">Mode</span>
            <span className={`font-semibold ${
              algo.data_source === 'live'       ? 'text-green-400'  :
              algo.data_source === 'ws_open'    ? 'text-blue-400'   :
              algo.data_source === 'last_close' ? 'text-yellow-300' : 'text-slate-500'
            }`}>
              {algo.data_source === 'live'       ? 'LIVE'       :
               algo.data_source === 'ws_open'    ? 'WS OPEN'    :
               algo.data_source === 'last_close' ? 'LAST CLOSE' : 'WAITING'}
            </span>
          </div>
          <div className="flex justify-between text-[9px]">
            <span className="text-slate-400">Engine</span>
            <span className={`font-semibold ${algo.running ? 'text-green-400' : 'text-slate-500'}`}>
              {algo.running ? 'RUNNING' : 'STOPPED'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
