import { useAlgoStore } from '../store/algoStore'

function MoodBadge({ mood }) {
  const colors = {
    BULLISH: 'bg-green-500/15 text-green-400 border-green-500/30',
    BEARISH: 'bg-red-500/15 text-red-400 border-red-500/30',
    NEUTRAL: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
  }
  return (
    <span className={`text-[9px] font-bold px-2 py-0.5 rounded border ${colors[mood] || colors.NEUTRAL}`}>
      {mood}
    </span>
  )
}

function SignalRow({ tip, type }) {
  const isBuy = tip.action === 'BUY'
  return (
    <div className={`flex items-center justify-between py-1.5 px-2 rounded-lg ${
      isBuy ? 'bg-green-500/5' : 'bg-red-500/5'
    }`}>
      <div className="flex items-center gap-2 min-w-0">
        <span className={`text-[8px] font-black px-1.5 py-0.5 rounded ${
          isBuy ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'
        }`}>
          {tip.action}
        </span>
        <div className="min-w-0">
          <div className="text-[10px] font-semibold text-white truncate">{tip.sym}</div>
          <div className="text-[8px] text-slate-500 truncate">{tip.name}</div>
        </div>
      </div>
      <div className="text-right flex-shrink-0 ml-2">
        <div className="text-[10px] font-mono text-slate-300">₹{tip.ltp?.toLocaleString('en-IN')}</div>
        <div className={`text-[8px] font-mono ${tip.day_chg_pct >= 0 ? 'text-green-400' : 'text-red-400'}`}>
          {tip.day_chg_pct >= 0 ? '+' : ''}{tip.day_chg_pct?.toFixed(2)}%
        </div>
      </div>
    </div>
  )
}

export default function TipsSummary() {
  const { tips } = useAlgoStore()
  const movers = tips?.top_movers || {}
  const intraday = tips?.intraday_signals || []
  const topBuys = intraday.filter(s => s.action === 'BUY').slice(0, 3)
  const topSells = intraday.filter(s => s.action === 'SELL').slice(0, 3)

  return (
    <div className="bg-card border border-border rounded-xl p-3">
      <div className="flex items-center justify-between mb-2.5">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-amber-500 before:rounded">
          Stock Tips
        </div>
        <MoodBadge mood={movers.mood || 'NEUTRAL'} />
      </div>

      {/* Market Mood Bar */}
      <div className="flex items-center gap-2 mb-3 px-2 py-1.5 rounded-lg bg-slate-800/50 border border-border">
        <div className="flex items-center gap-1.5 text-[9px]">
          <span className="text-green-400 font-bold">{movers.buy_count || 0}</span>
          <span className="text-slate-500">Buy</span>
        </div>
        <div className="flex-1 h-1.5 bg-slate-700 rounded-full overflow-hidden flex">
          <div
            className="bg-green-500 h-full transition-all duration-500"
            style={{ width: `${(movers.buy_count || 0) * 2}%` }}
          />
          <div
            className="bg-yellow-500 h-full transition-all duration-500"
            style={{ width: `${(movers.hold_count || 0) * 2}%` }}
          />
          <div
            className="bg-red-500 h-full transition-all duration-500"
            style={{ width: `${(movers.sell_count || 0) * 2}%` }}
          />
        </div>
        <div className="flex items-center gap-1.5 text-[9px]">
          <span className="text-slate-500">Sell</span>
          <span className="text-red-400 font-bold">{movers.sell_count || 0}</span>
        </div>
      </div>

      {/* Top Signals */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="text-[8px] uppercase tracking-wider text-green-400/70 font-semibold mb-1.5 px-1">
            Top Buys
          </div>
          <div className="space-y-1">
            {topBuys.length > 0 ? topBuys.map(t => (
              <SignalRow key={t.sym} tip={t} type="buy" />
            )) : (
              <div className="text-[9px] text-slate-600 px-2 py-2">No strong buy signals</div>
            )}
          </div>
        </div>
        <div>
          <div className="text-[8px] uppercase tracking-wider text-red-400/70 font-semibold mb-1.5 px-1">
            Top Sells
          </div>
          <div className="space-y-1">
            {topSells.length > 0 ? topSells.map(t => (
              <SignalRow key={t.sym} tip={t} type="sell" />
            )) : (
              <div className="text-[9px] text-slate-600 px-2 py-2">No strong sell signals</div>
            )}
          </div>
        </div>
      </div>

      {/* Strongest & Weakest Movers */}
      <div className="mt-3 pt-2 border-t border-border">
        <div className="flex gap-3">
          <div className="flex-1">
            <div className="text-[8px] uppercase tracking-wider text-emerald-400/70 font-semibold mb-1">Strongest</div>
            {(movers.strongest || []).slice(0, 3).map(s => (
              <div key={s.sym} className="flex justify-between items-center text-[9px] py-0.5">
                <span className="text-slate-300 font-medium">{s.sym}</span>
                <span className="font-mono text-emerald-400">{s.score}</span>
              </div>
            ))}
          </div>
          <div className="w-px bg-border" />
          <div className="flex-1">
            <div className="text-[8px] uppercase tracking-wider text-red-400/70 font-semibold mb-1">Weakest</div>
            {(movers.weakest || []).slice(0, 3).map(s => (
              <div key={s.sym} className="flex justify-between items-center text-[9px] py-0.5">
                <span className="text-slate-300 font-medium">{s.sym}</span>
                <span className="font-mono text-red-400">{s.score}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Avg Score */}
      <div className="mt-2 text-center">
        <span className="text-[8px] text-slate-500">Market Score: </span>
        <span className={`text-[10px] font-black font-mono ${
          (movers.avg_score || 50) >= 55 ? 'text-green-400' :
          (movers.avg_score || 50) <= 45 ? 'text-red-400' : 'text-yellow-300'
        }`}>
          {(movers.avg_score || 50).toFixed(1)}/100
        </span>
      </div>
    </div>
  )
}
