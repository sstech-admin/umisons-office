import { useAlgoStore } from '../store/algoStore'

function Badge({ pass: ok, passLabel, failLabel }) {
  return (
    <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${
      ok ? 'bg-green-500/12 text-green-400 border-green-500/40'
         : 'bg-red-500/10 text-red-400 border-red-500/30'
    }`}>
      {ok ? passLabel : failLabel}
    </span>
  )
}

function SignalCard({ type }) {
  const { market, algo, config } = useAlgoStore()
  const isCE = type === 'CE'
  const pos = isCE ? algo.open_ce : algo.open_pe
  const status = pos ? 'ACTIVE' : 'WAITING'
  const statusCls = pos
    ? 'bg-green-500/15 text-green-400 border-green-500/40'
    : 'bg-slate-700/30 text-slate-500 border-border'

  const {
    flow_score = 0,
    stocks_up = 0,
    stocks_down = 0,
    wtd_up_pct = 0,
    wtd_down_pct = 0,
    buy_pressure = 50,
    ce_signal = false,
    pe_signal = false,
    vix = 0,
  } = market

  const flowOk = isCE ? flow_score >= 20 : flow_score <= -20
  const stocksOk = isCE
    ? (stocks_up >= 20 || wtd_up_pct >= 55)
    : (stocks_down >= 20 || wtd_down_pct >= 55)
  const vOk = isCE ? (vix <= config.vix_max_ce) : (vix >= config.vix_min_pe && vix <= config.vix_max_pe)
  const pnl = pos?.pnl ?? null

  return (
    <div className="bg-card border border-border rounded-xl p-3 flex items-center gap-3">
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-sm font-black shrink-0 ${
        isCE ? 'bg-green-500/15 text-green-400 border border-green-500/30'
             : 'bg-red-500/15 text-red-400 border border-red-500/30'
      }`}>
        {type}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[10px] text-slate-500">{isCE ? 'CALL OPTION Signal' : 'PUT OPTION Signal'}</div>
        <div className="font-bold text-[13px]">
          {pos ? `NIFTY ${pos.strike} ${type}` : `NIFTY ${isCE ? (Math.round(market.nifty/50)*50+50) : (Math.round(market.nifty/50)*50-50)} ${type}`}
        </div>
        {pos ? (
          <div className={`text-[9px] ${pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
            Entry:₹{pos.entry?.toFixed(2)} | LTP:₹{pos.ltp?.toFixed(2)} | P&L:{pnl >= 0 ? '+' : ''}₹{pnl?.toFixed(0)}
          </div>
        ) : (
          <div className="text-[9px] text-slate-600">Entry: — | LTP: — | P&L: —</div>
        )}
        <div className="flex gap-1.5 mt-1.5">
          <Badge pass={flowOk}
            passLabel={`Flow ${flow_score > 0 ? '+' : ''}${flow_score.toFixed(0)}`}
            failLabel={`Flow ${flow_score > 0 ? '+' : ''}${flow_score.toFixed(0)}`} />
          <Badge pass={stocksOk}
            passLabel={isCE ? `↑${stocks_up}/50` : `↓${stocks_down}/50`}
            failLabel={isCE ? `↑${stocks_up}/50` : `↓${stocks_down}/50`} />
          <Badge pass={vOk}
            passLabel={`VIX ${vix?.toFixed(1)}`}
            failLabel={isCE ? 'VIX High' : 'VIX Low'} />
        </div>
      </div>
      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border shrink-0 ${statusCls}`}>{status}</span>
    </div>
  )
}

export default function SignalBar() {
  return (
    <div className="grid grid-cols-2 gap-3">
      <SignalCard type="CE" />
      <SignalCard type="PE" />
    </div>
  )
}
