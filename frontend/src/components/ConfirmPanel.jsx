import { useAlgoStore } from '../store/algoStore'
import { DataSourceBadge } from './StockGrid'

function ConfirmBox({ title, icon, status, value }) {
  const cls = status === 'pass' ? 'border-green-500/40 bg-green-500/8'
            : status === 'fail' ? 'border-red-500/40 bg-red-500/8'
            : 'border-border bg-transparent'
  return (
    <div className={`rounded-lg p-2 border text-center ${cls}`}>
      <div className="text-[8px] font-semibold uppercase tracking-wider text-slate-400 mb-1">{title}</div>
      <div className="text-xl mb-1">{icon}</div>
      <div className="text-[8px] text-slate-400 leading-tight">{value}</div>
    </div>
  )
}

export default function ConfirmPanel() {
  const { market, config, algo } = useAlgoStore()
  const {
    flow_score = 0,
    stocks_up = 0,
    stocks_down = 0,
    wtd_up_pct = 0,
    wtd_down_pct = 0,
    buy_pressure = 50,
    has_volume_data = false,
    ce_signal = false,
    pe_signal = false,
    ce_momentum_ok = false,
    pe_momentum_ok = false,
    momentum_reason = '',
    vix = 0,
  } = market

  const vixOkCE = vix <= config.vix_max_ce
  const vixOkPE = vix >= config.vix_min_pe && vix <= config.vix_max_pe

  // Flow direction check
  const flowBullish = flow_score >= 20
  const flowBearish = flow_score <= -20
  // Stock count check
  const stocksBullish = stocks_up >= 20 || wtd_up_pct >= 55
  const stocksBearish = stocks_down >= 20 || wtd_down_pct >= 55

  // What's blocking?
  const ceBlocked = flowBullish && stocksBullish && !ce_signal
  const peBlocked = flowBearish && stocksBearish && !pe_signal
  let blockReason = ''
  if (ceBlocked) {
    if (!vixOkCE) blockReason = 'VIX too high'
    else if (!ce_momentum_ok) blockReason = `Momentum weak: ${momentum_reason}`
    else blockReason = 'Cooldown or post-profit gate'
  }
  if (peBlocked) {
    if (!vixOkPE) blockReason = 'VIX out of range'
    else if (!pe_momentum_ok) blockReason = `Momentum weak: ${momentum_reason}`
    else blockReason = 'Cooldown or post-profit gate'
  }

  let resultText = '— Scanning volume flow across NIFTY 50 —'
  let resultColor = 'text-slate-500'
  if (ce_signal) {
    resultText = `🟢 CE SIGNAL — Flow:${flow_score > 0 ? '+' : ''}${flow_score.toFixed(0)} | ${stocks_up} stocks up | Momentum OK`
    resultColor = 'text-green-400'
  } else if (pe_signal) {
    resultText = `🔴 PE SIGNAL — Flow:${flow_score.toFixed(0)} | ${stocks_down} stocks down | Momentum OK`
    resultColor = 'text-red-400'
  } else if (ceBlocked || peBlocked) {
    const dir = ceBlocked ? 'Bullish' : 'Bearish'
    const score = flow_score > 0 ? '+' + flow_score.toFixed(0) : flow_score.toFixed(0)
    resultText = `⏸️ ${dir} flow (${score}) — ${blockReason}`
    resultColor = 'text-yellow-400'
  }

  const sell_pressure = 100 - buy_pressure

  return (
    <div className="bg-card border border-border rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-blue-500 before:rounded">
          Volume Flow — Entry Signal
        </div>
        <DataSourceBadge source={algo.data_source} savedAt={algo.last_saved_at} />
      </div>
      <div className="grid grid-cols-4 gap-2 mb-2">
        <ConfirmBox
          title="📊 Flow Score"
          icon={flowBullish ? '🟢' : flowBearish ? '🔴' : '⏳'}
          status={flowBullish || flowBearish ? 'pass' : 'wait'}
          value={`${flow_score > 0 ? '+' : ''}${flow_score.toFixed(0)} (need ±20)`}
        />
        <ConfirmBox
          title="📈 Stocks Moving"
          icon={stocksBullish ? '📈' : stocksBearish ? '📉' : '⏳'}
          status={stocksBullish || stocksBearish ? 'pass' : 'wait'}
          value={`↑${stocks_up} ↓${stocks_down} (need 20+)`}
        />
        <ConfirmBox
          title="⚡ India VIX"
          icon={vixOkCE ? '✅' : vixOkPE ? '🔴' : '⛔'}
          status={vixOkCE || vixOkPE ? 'pass' : 'fail'}
          value={`${vix?.toFixed(2)} — ${vixOkCE ? 'CE Zone' : vixOkPE ? 'PE Zone' : 'Danger'}`}
        />
        <ConfirmBox
          title="🚀 Momentum"
          icon={(flowBullish && ce_momentum_ok) || (flowBearish && pe_momentum_ok) ? '✅' : (flowBullish || flowBearish) ? '⏳' : '—'}
          status={(flowBullish && ce_momentum_ok) || (flowBearish && pe_momentum_ok) ? 'pass' : (flowBullish || flowBearish) ? 'fail' : 'wait'}
          value={flowBullish || flowBearish
            ? (ce_momentum_ok || pe_momentum_ok
              ? (momentum_reason.includes('30s') ? 'Steady trend ✓' : 'Strong momentum ✓')
              : (momentum_reason.includes('spike') ? 'Spike detected — stabilizing'
                : momentum_reason.includes('smooth') ? 'Smoothed avg too low'
                : momentum_reason.includes('rising') ? 'Flow not rising'
                : momentum_reason.includes('slope') ? 'Slope too weak'
                : 'Waiting for buildup'))
            : 'Need flow ±20 first'}
        />
      </div>
      {/* Buy/Sell Pressure Bar */}
      <div className="mb-2">
        <div className="flex justify-between text-[8px] text-slate-500 mb-0.5">
          <span className="text-green-400 font-mono">Buy: {buy_pressure.toFixed(0)}%</span>
          <span className="text-[8px] text-slate-600">{has_volume_data ? 'Order Book' : 'Price Direction'}</span>
          <span className="text-red-400 font-mono">Sell: {sell_pressure.toFixed(0)}%</span>
        </div>
        <div className="relative h-2 rounded-full overflow-hidden bg-slate-800 flex">
          <div className="h-full bg-green-500 transition-all duration-500" style={{ width: `${buy_pressure}%` }} />
          <div className="h-full bg-red-500 transition-all duration-500" style={{ width: `${sell_pressure}%` }} />
        </div>
      </div>
      <div className={`text-center text-[11px] font-bold ${resultColor}`}>{resultText}</div>
    </div>
  )
}
