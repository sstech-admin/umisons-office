import { useAlgoStore } from '../store/algoStore'

const fmt = (n) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function NavBar() {
  const { market, algo, wsConnected } = useAlgoStore()
  const feedLabel =
    algo.data_source === 'live'       ? '● LIVE'       :
    algo.data_source === 'ws_open'    ? '● WS OPEN'    :
    algo.data_source === 'last_close' ? '● LAST CLOSE' : '● WAITING'
  const feedColor =
    algo.data_source === 'live'       ? 'text-green-400'  :
    algo.data_source === 'ws_open'    ? 'text-blue-400'   :
    algo.data_source === 'last_close' ? 'text-yellow-300' : 'text-slate-500'
  const chg = market.nifty_change_pct ?? 0
  const pnl = algo.total_pnl ?? 0

  return (
    <nav className="sticky top-0 z-50 flex items-center justify-between px-5 py-2.5 bg-panel border-b border-border">
      {/* Brand */}
      <div className="flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center font-black text-sm">IA</div>
        <span className="font-bold text-[15px] tracking-wide">Indian Algo Trader</span>
        <span className="ml-1 text-[9px] uppercase tracking-widest text-slate-500 bg-card border border-border px-2 py-0.5 rounded-full">v3.0</span>
      </div>

      {/* Stats */}
      <div className="flex items-center gap-6">
        <Stat label="NIFTY 50" value={fmt(market.nifty)} color="text-blue-400" />
        <Stat
          label="Day Change"
          value={`${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`}
          color={chg >= 0 ? 'text-green-400' : 'text-red-400'}
        />
        <Stat
          label="Today P&L"
          value={`${pnl >= 0 ? '+' : ''}₹${Math.abs(pnl).toFixed(0)}`}
          color={pnl >= 0 ? 'text-green-400' : 'text-red-400'}
        />
        <Stat label="India VIX" value={market.vix?.toFixed(2)} color={market.vix < 15 ? 'text-green-400' : market.vix > 22 ? 'text-red-400' : 'text-yellow-400'} />
        <Stat label="Wtd Breadth" value={`${market.wtd_adv_pct?.toFixed(1)}%`} color={market.wtd_adv_pct > 55 ? 'text-green-400' : market.wtd_adv_pct < 45 ? 'text-red-400' : 'text-slate-400'} />
        <Stat label="Feed" value={feedLabel} color={feedColor} small />
      </div>

      {/* Account + status */}
      <div className="flex items-center gap-3">
        {/* Paper Trading badge */}
        <div className="flex items-center gap-1 bg-amber-500/10 border border-amber-500/30 rounded-full px-2.5 py-0.5">
          <span className="text-[9px] font-bold text-amber-400 uppercase tracking-wider">📝 Paper Trading</span>
        </div>
        <div className="bg-card border border-border rounded-lg px-3 py-1.5">
          <div className="font-semibold text-xs">Smit Patel</div>
          <div className="text-[10px] text-slate-500">Capital: ₹5,00,000</div>
        </div>
        <div className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-green-400 pulse-live' : 'bg-red-400'}`} />
        <span className={`text-[11px] font-semibold ${wsConnected ? 'text-green-400' : 'text-red-400'}`}>
          {algo.running ? '● RUNNING' : wsConnected ? 'READY' : 'OFFLINE'}
        </span>
      </div>
    </nav>
  )
}

function Stat({ label, value, color, small }) {
  return (
    <div className="text-center">
      <div className="text-[9px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className={`font-bold font-mono tabular-nums ${small ? 'text-xs' : 'text-[17px]'} ${color}`}>{value}</div>
    </div>
  )
}
