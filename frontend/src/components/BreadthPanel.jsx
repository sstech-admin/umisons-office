import { useMemo } from 'react'
import { useAlgoStore } from '../store/algoStore'
import { DataSourceBadge } from './StockGrid'

function BreadthBar({ advPct, decPct }) {
  return (
    <div className="relative h-4 rounded-full overflow-hidden bg-slate-800 flex">
      <div
        className="h-full bg-green-500 transition-all duration-700 ease-out"
        style={{ width: `${advPct}%` }}
      />
      <div
        className="h-full bg-red-500 transition-all duration-700 ease-out"
        style={{ width: `${decPct}%` }}
      />
    </div>
  )
}

function MiniStat({ label, value, color }) {
  return (
    <div className="text-center">
      <div className="text-[8px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`font-bold font-mono text-[13px] ${color}`}>{value}</div>
    </div>
  )
}

export default function BreadthPanel() {
  const { market, algo } = useAlgoStore()
  const {
    stocks_up = 0,
    stocks_down = 0,
    wtd_up_pct = 0,
    wtd_down_pct = 0,
    flow_score = 0,
    raw_adv = 0,
    raw_dec = 0,
  } = market

  const flatCount = Math.max(0, 50 - stocks_up - stocks_down)

  const signal = useMemo(() => {
    if (flow_score >= 20 && (stocks_up >= 20 || wtd_up_pct >= 55))
      return { text: `📈 Bullish Flow (${flow_score > 0 ? '+' : ''}${flow_score.toFixed(0)}) — CE Bias`, color: 'text-green-400', bg: 'bg-green-500/8 border-green-500/30' }
    if (flow_score <= -20 && (stocks_down >= 20 || wtd_down_pct >= 55))
      return { text: `📉 Bearish Flow (${flow_score.toFixed(0)}) — PE Bias`, color: 'text-red-400', bg: 'bg-red-500/8 border-red-500/30' }
    return { text: `⚖️ Neutral Flow (${flow_score > 0 ? '+' : ''}${flow_score.toFixed(0)}) — No Bias`, color: 'text-slate-400', bg: 'bg-slate-700/20 border-border' }
  }, [flow_score, stocks_up, stocks_down, wtd_up_pct, wtd_down_pct])

  return (
    <div className="bg-card border border-border rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-cyan-500 before:rounded">
          NIFTY 50 Volume Flow
        </div>
        <DataSourceBadge source={algo.data_source} savedAt={algo.last_saved_at} />
      </div>

      <div className="grid grid-cols-3 gap-3 mb-3">
        <MiniStat
          label="Stocks Up"
          value={stocks_up}
          color="text-green-400"
        />
        <MiniStat
          label="Stocks Down"
          value={stocks_down}
          color="text-red-400"
        />
        <MiniStat
          label="Flat"
          value={flatCount}
          color="text-slate-400"
        />
      </div>

      <div className="mb-1.5">
        <div className="flex justify-between text-[9px] text-slate-500 mb-1">
          <span className="text-green-400 font-mono">{wtd_up_pct?.toFixed(1)}% Wtd Up</span>
          <span className="text-red-400 font-mono">{wtd_down_pct?.toFixed(1)}% Wtd Down</span>
        </div>
        <BreadthBar advPct={wtd_up_pct} decPct={wtd_down_pct} />
        <div className="flex justify-between text-[8px] text-slate-600 mt-0.5">
          <span>Weighted by NIFTY index weight</span>
          <span>Signal: ≥55% or 20+ stocks</span>
        </div>
      </div>

      <div className={`rounded-lg border px-3 py-2 text-center text-[11px] font-bold ${signal.bg} ${signal.color} mt-2`}>
        {signal.text}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1.5 text-[9px]">
        <div className="bg-slate-800/40 rounded-lg p-2">
          <div className="text-slate-500 mb-0.5">Volume Flow Strategy</div>
          <div className="text-slate-400 leading-relaxed">Tracks price direction + buy/sell pressure across all 50 NIFTY stocks to detect market momentum.</div>
        </div>
        <div className="bg-slate-800/40 rounded-lg p-2">
          <div className="text-slate-500 mb-0.5">High Conviction</div>
          <div className="text-slate-400 leading-relaxed">Only 2-3 trades/day. Enters when 20+ stocks align in one direction with strong flow score.</div>
        </div>
      </div>
    </div>
  )
}
