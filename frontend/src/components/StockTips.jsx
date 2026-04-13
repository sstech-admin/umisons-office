import { useState, useRef, useEffect } from 'react'
import { useAlgoStore } from '../store/algoStore'

const SUB_TABS = ['Intraday Signals', 'Swing Picks', 'Scorecard']

// ─── Shared Components ──────────────────────────────────────────────────────

function ScoreBadge({ score }) {
  let bg, text
  if (score >= 80)      { bg = 'bg-green-500/20'; text = 'text-green-300' }
  else if (score >= 65) { bg = 'bg-green-500/10'; text = 'text-green-400' }
  else if (score <= 20) { bg = 'bg-red-500/20'; text = 'text-red-300' }
  else if (score <= 35) { bg = 'bg-red-500/10'; text = 'text-red-400' }
  else                  { bg = 'bg-slate-700/50'; text = 'text-slate-400' }
  return (
    <span className={`text-[10px] font-black font-mono px-1.5 py-0.5 rounded ${bg} ${text}`}>
      {score}
    </span>
  )
}

function RecBadge({ rec }) {
  const cls = {
    BUY:  'bg-green-500/15 text-green-400 border-green-500/30',
    SELL: 'bg-red-500/15 text-red-400 border-red-500/30',
    HOLD: 'bg-slate-600/30 text-slate-400 border-slate-600/40',
  }
  return (
    <span className={`text-[8px] font-black px-2 py-0.5 rounded border ${cls[rec] || cls.HOLD}`}>
      {rec}
    </span>
  )
}

function DirectionArrow({ dir, chgPct }) {
  const pct = chgPct != null ? Math.abs(chgPct).toFixed(2) : null
  if (dir === 'up')   return <span className="text-green-400 text-[10px]" title={pct ? `+${pct}%` : ''}>▲</span>
  if (dir === 'down') return <span className="text-red-400 text-[10px]" title={pct ? `-${pct}%` : ''}>▼</span>
  return <span className="text-slate-500 text-[10px]">●</span>
}

// ─── Alert Badge Component ──────────────────────────────────────────────────
function AlertBadges({ alerts }) {
  if (!alerts || alerts.length === 0) return null
  const badgeMap = {
    TARGET_HIT:   { label: 'TARGET HIT',   cls: 'bg-green-500/20 text-green-300 border-green-500/40' },
    NEAR_TARGET:  { label: 'Near Target',   cls: 'bg-green-500/10 text-green-400 border-green-500/30' },
    SL_HIT:       { label: 'SL HIT',       cls: 'bg-red-500/20 text-red-300 border-red-500/40' },
    NEAR_SL:      { label: 'Near SL',      cls: 'bg-red-500/10 text-red-400 border-red-500/30' },
    BREAKOUT:     { label: 'Breakout',      cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
    BREAKDOWN:    { label: 'Breakdown',     cls: 'bg-orange-500/15 text-orange-400 border-orange-500/30' },
    '52W_HIGH':   { label: '52W High',     cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30' },
    '52W_LOW':    { label: '52W Low',      cls: 'bg-pink-500/15 text-pink-400 border-pink-500/30' },
    OVERBOUGHT:   { label: 'Overbought',   cls: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30' },
    OVERSOLD:     { label: 'Oversold',     cls: 'bg-purple-500/10 text-purple-400 border-purple-500/30' },
  }
  return (
    <div className="flex flex-wrap gap-0.5">
      {alerts.map(a => {
        const b = badgeMap[a]
        if (!b) return null
        return <span key={a} className={`text-[6px] font-bold px-1 py-0.5 rounded border ${b.cls}`}>{b.label}</span>
      })}
    </div>
  )
}

// ─── Live CMP with change indicator ─────────────────────────────────────────
function LiveCMP({ ltp, chgPct, direction }) {
  return (
    <div className="flex items-center gap-1">
      <span className="font-mono font-semibold text-white">{ltp?.toLocaleString('en-IN')}</span>
      <span className={`text-[8px] font-mono font-bold ${
        chgPct > 0 ? 'text-green-400' : chgPct < 0 ? 'text-red-400' : 'text-slate-500'
      }`}>
        {chgPct > 0 ? '▲' : chgPct < 0 ? '▼' : '●'}{' '}{Math.abs(chgPct || 0).toFixed(2)}%
      </span>
    </div>
  )
}

// ─── Sector Badge ───────────────────────────────────────────────────────────
function SectorBadge({ sector }) {
  if (!sector || sector === '—') return null
  const colors = {
    'Banking': 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    'IT': 'bg-purple-500/10 text-purple-400 border-purple-500/20',
    'Oil & Gas': 'bg-orange-500/10 text-orange-400 border-orange-500/20',
    'FMCG': 'bg-green-500/10 text-green-400 border-green-500/20',
    'Auto': 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
    'Pharma': 'bg-pink-500/10 text-pink-400 border-pink-500/20',
  }
  const cls = colors[sector] || 'bg-slate-700/30 text-slate-400 border-slate-600/30'
  return <span className={`text-[6px] font-semibold px-1 py-0.5 rounded border ${cls}`}>{sector}</span>
}

// ─── Format large numbers (market cap) ──────────────────────────────────────
function formatMCap(cr) {
  if (!cr) return '—'
  if (cr >= 100000) return `${(cr / 100000).toFixed(1)}L Cr`
  return `${(cr / 1000).toFixed(0)}K Cr`
}

// ─── Intraday Signals Panel ──────────────────────────────────────────────────
function IntradayPanel({ signals }) {
  if (!signals || signals.length === 0) {
    return (
      <div className="text-center py-10 text-slate-500 text-[11px]">
        No strong intraday signals right now. Waiting for market momentum...
      </div>
    )
  }
  const stableSort = (arr) => [...arr].sort((a, b) => b.score - a.score || a.sym.localeCompare(b.sym))
  const buys = stableSort(signals.filter(s => s.action === 'BUY'))
  const sells = stableSort(signals.filter(s => s.action === 'SELL'))

  return (
    <div className="space-y-3">
      {buys.length > 0 && (
        <div>
          <div className="text-[9px] uppercase tracking-wider text-green-400/80 font-bold mb-2 flex items-center gap-1.5">
            <span className="w-1 h-1 rounded-full bg-green-400" /> Buy Signals ({buys.length})
          </div>
          <div className="space-y-1.5">
            {buys.map(sig => <SignalCard key={sig.sym} sig={sig} />)}
          </div>
        </div>
      )}
      {sells.length > 0 && (
        <div>
          <div className="text-[9px] uppercase tracking-wider text-red-400/80 font-bold mb-2 flex items-center gap-1.5">
            <span className="w-1 h-1 rounded-full bg-red-400" /> Sell Signals ({sells.length})
          </div>
          <div className="space-y-1.5">
            {sells.map(sig => <SignalCard key={sig.sym} sig={sig} />)}
          </div>
        </div>
      )}
    </div>
  )
}

function SignalCard({ sig }) {
  const isBuy = sig.action === 'BUY'
  return (
    <div className={`rounded-xl border p-3 ${
      isBuy ? 'bg-green-500/5 border-green-500/20' : 'bg-red-500/5 border-red-500/20'
    }`}>
      {/* Header: Stock name + alerts + score */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <RecBadge rec={sig.action} />
          <span className="text-[11px] font-bold text-white">{sig.sym}</span>
          <span className="text-[9px] text-slate-500">{sig.name}</span>
          <SectorBadge sector={sig.sector} />
          {sig.top10 && (
            <span className="text-[7px] bg-amber-500/15 text-amber-400 border border-amber-500/30 rounded px-1 py-0.5 font-bold">TOP10</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <AlertBadges alerts={sig.alerts} />
          <ScoreBadge score={sig.score} />
        </div>
      </div>

      {/* Row 1: CMP + Entry + Target + SL + R:R */}
      <div className="grid grid-cols-5 gap-3 text-[9px]">
        <div>
          <div className="text-slate-500 text-[8px] mb-0.5">CMP (Live)</div>
          <LiveCMP ltp={sig.ltp} chgPct={sig.day_chg_pct} direction={sig.direction} />
        </div>
        <div>
          <div className="text-slate-500 text-[8px] mb-0.5">Entry Range</div>
          <div className="font-mono text-blue-400 font-semibold">
            {sig.entry_low?.toLocaleString('en-IN')} – {sig.entry_high?.toLocaleString('en-IN')}
          </div>
          <div className="text-[7px] text-slate-600 font-mono">
            {sig.dist_from_entry > 0 ? `+${sig.dist_from_entry}% above` : `${sig.dist_from_entry}% below`}
          </div>
        </div>
        <div>
          <div className="text-slate-500 text-[8px] mb-0.5">Target</div>
          <div className={`font-mono font-semibold ${isBuy ? 'text-green-400' : 'text-red-400'}`}>
            {sig.target?.toLocaleString('en-IN')}
          </div>
          <div className="text-[7px] font-mono text-green-400/70">+{sig.target_pct}% ({sig.dist_from_target?.toFixed(1)}% away)</div>
        </div>
        <div>
          <div className="text-slate-500 text-[8px] mb-0.5">Stop Loss</div>
          <div className="font-mono text-red-400 font-semibold">{sig.stop_loss?.toLocaleString('en-IN')}</div>
          <div className="text-[7px] font-mono text-red-400/70">-{sig.sl_pct}% ({sig.dist_from_sl?.toFixed(1)}% cushion)</div>
        </div>
        <div>
          <div className="text-slate-500 text-[8px] mb-0.5">Risk:Reward</div>
          <div className={`font-mono font-semibold ${
            sig.rr_ratio >= 1.5 ? 'text-green-400' : sig.rr_ratio >= 1 ? 'text-yellow-300' : 'text-red-400'
          }`}>1:{sig.rr_ratio?.toFixed(1)}</div>
        </div>
      </div>

      {/* Row 2: Fundamentals */}
      <div className="mt-2 flex items-center gap-3 text-[8px] text-slate-400 bg-slate-800/30 rounded-lg px-2.5 py-1.5">
        {sig.pe_ratio != null && <span>PE: <span className="text-white font-mono">{sig.pe_ratio}</span></span>}
        {sig.market_cap_cr != null && <span>MCap: <span className="text-white font-mono">{formatMCap(sig.market_cap_cr)}</span></span>}
        {sig.div_yield != null && <span>Div: <span className="text-white font-mono">{sig.div_yield}%</span></span>}
        {sig.high_52w != null && (
          <span>52W: <span className="text-green-400/70 font-mono">{sig.high_52w?.toLocaleString('en-IN')}</span>
            <span className="text-slate-600"> / </span>
            <span className="text-red-400/70 font-mono">{sig.low_52w?.toLocaleString('en-IN')}</span>
          </span>
        )}
        {sig.next_earnings && sig.next_earnings !== '—' && (
          <span>Earnings: <span className="text-cyan-400 font-mono">{sig.next_earnings}</span></span>
        )}
      </div>

      {/* Row 3: Reason */}
      {sig.reason && (
        <div className="mt-1.5 text-[8px] text-slate-400 bg-slate-800/40 rounded-lg px-2.5 py-1">
          {sig.reason}
        </div>
      )}
    </div>
  )
}

// ─── Swing Picks Panel ───────────────────────────────────────────────────────
function SwingPanel({ picks }) {
  if (!picks || picks.length === 0) {
    return (
      <div className="text-center py-10 text-slate-500 text-[11px]">
        No swing picks available. Waiting for stronger setups...
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[9px]">
        <thead>
          <tr className="text-slate-500 text-[8px] uppercase tracking-wider border-b border-border">
            <th className="text-left py-2.5 px-2">Stock</th>
            <th className="text-center py-2.5 px-1">Signal</th>
            <th className="text-right py-2.5 px-1">CMP</th>
            <th className="text-center py-2.5 px-1">Chg%</th>
            <th className="text-center py-2.5 px-1">Entry</th>
            <th className="text-right py-2.5 px-1">SL</th>
            <th className="text-right py-2.5 px-1">Target</th>
            <th className="text-center py-2.5 px-1">R:R</th>
            <th className="text-center py-2.5 px-1">PE</th>
            <th className="text-center py-2.5 px-1">52W</th>
            <th className="text-center py-2.5 px-1">Alerts</th>
            <th className="text-center py-2.5 px-2">Hold</th>
          </tr>
        </thead>
        <tbody>
          {picks.map((p, i) => {
            const isBuy = p.action === 'BUY'
            return (
              <tr key={p.sym} className={`border-b border-border/50 hover:bg-slate-800/30 transition-colors ${i % 2 === 0 ? '' : 'bg-slate-800/10'}`}>
                <td className="py-2 px-2">
                  <div className="flex items-center gap-1">
                    <DirectionArrow dir={p.day_chg_pct > 0 ? 'up' : p.day_chg_pct < 0 ? 'down' : 'flat'} />
                    <span className="font-semibold text-white text-[10px]">{p.sym}</span>
                    <SectorBadge sector={p.sector} />
                  </div>
                  <div className="text-[7px] text-slate-500 pl-3.5">{p.name}</div>
                </td>
                <td className="text-center py-2 px-1"><RecBadge rec={p.action} /></td>
                <td className="text-right py-2 px-1 font-mono text-white font-semibold">{p.ltp?.toLocaleString('en-IN')}</td>
                <td className="text-center py-2 px-1">
                  <span className={`font-mono font-bold text-[9px] ${p.day_chg_pct > 0 ? 'text-green-400' : p.day_chg_pct < 0 ? 'text-red-400' : 'text-slate-500'}`}>
                    {p.day_chg_pct > 0 ? '+' : ''}{p.day_chg_pct?.toFixed(2)}%
                  </span>
                </td>
                <td className="text-center py-2 px-1 font-mono text-blue-400 text-[8px]">
                  {p.entry_low?.toLocaleString('en-IN')}–{p.entry_high?.toLocaleString('en-IN')}
                </td>
                <td className="text-right py-2 px-1">
                  <div className="font-mono text-red-400 font-semibold">{p.stop_loss?.toLocaleString('en-IN')}</div>
                  <div className="text-[7px] text-red-400/60">-{p.sl_pct}%</div>
                </td>
                <td className="text-right py-2 px-1">
                  <div className={`font-mono font-semibold ${isBuy ? 'text-green-400' : 'text-green-400'}`}>{p.target?.toLocaleString('en-IN')}</div>
                  <div className="text-[7px] text-green-400/60">+{p.target_pct}%</div>
                </td>
                <td className="text-center py-2 px-1">
                  <span className={`font-mono font-bold text-[9px] ${
                    p.rr_ratio >= 1.5 ? 'text-green-400' : p.rr_ratio >= 1 ? 'text-yellow-300' : 'text-red-400'
                  }`}>1:{p.rr_ratio?.toFixed(1)}</span>
                </td>
                <td className="text-center py-2 px-1 font-mono text-[8px] text-slate-400">
                  {p.pe_ratio || '—'}
                </td>
                <td className="text-center py-2 px-1 text-[7px] font-mono">
                  <span className="text-green-400/60">{p.high_52w?.toLocaleString('en-IN')}</span>
                  <span className="text-slate-600">/</span>
                  <span className="text-red-400/60">{p.low_52w?.toLocaleString('en-IN')}</span>
                </td>
                <td className="text-center py-2 px-1">
                  <AlertBadges alerts={p.alerts} />
                </td>
                <td className="text-center py-2 px-2">
                  <span className="text-[8px] bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded px-1.5 py-0.5">
                    {p.holding_period}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ─── Full Scorecard Panel ────────────────────────────────────────────────────
function ScorecardPanel({ scorecard }) {
  const [filter, setFilter] = useState('ALL')
  const [sortKey, setSortKey] = useState('score')
  const [expandedRow, setExpandedRow] = useState(null)

  const filtered = (scorecard || []).filter(s => {
    if (filter === 'ALL') return true
    return s.recommendation === filter
  })

  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0
    if (sortKey === 'score') cmp = b.score - a.score
    else if (sortKey === 'chg') cmp = b.day_chg_pct - a.day_chg_pct
    else if (sortKey === 'rsi') cmp = b.rsi - a.rsi
    else if (sortKey === 'wt') cmp = b.wt - a.wt
    else if (sortKey === 'pe') cmp = (a.pe_ratio || 999) - (b.pe_ratio || 999)
    return cmp !== 0 ? cmp : a.sym.localeCompare(b.sym)
  })

  return (
    <div>
      {/* Filters & Sort */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex gap-1">
          {['ALL', 'BUY', 'HOLD', 'SELL'].map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`text-[8px] font-bold uppercase px-2.5 py-1 rounded-lg border transition-colors ${
                filter === f
                  ? f === 'BUY' ? 'bg-green-500/15 text-green-400 border-green-500/30'
                    : f === 'SELL' ? 'bg-red-500/15 text-red-400 border-red-500/30'
                    : f === 'HOLD' ? 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30'
                    : 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                  : 'bg-slate-800/50 text-slate-500 border-border hover:text-slate-300'
              }`}
            >
              {f} {f !== 'ALL' && `(${(scorecard || []).filter(s => s.recommendation === f).length})`}
            </button>
          ))}
        </div>
        <div className="flex gap-1 text-[8px]">
          <span className="text-slate-500 py-1">Sort:</span>
          {[['score','Score'],['chg','Change'],['rsi','RSI'],['wt','Weight'],['pe','PE']].map(([k,label]) => (
            <button key={k} onClick={() => setSortKey(k)}
              className={`px-2 py-1 rounded border transition-colors ${
                sortKey === k
                  ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                  : 'bg-slate-800/50 text-slate-500 border-border hover:text-slate-300'
              }`}
            >{label}</button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
        <table className="w-full text-[9px]">
          <thead className="sticky top-0 bg-card z-10">
            <tr className="text-slate-500 text-[8px] uppercase tracking-wider border-b border-border">
              <th className="text-left py-2 px-2">#</th>
              <th className="text-left py-2 px-1">Stock</th>
              <th className="text-center py-2 px-1">Signal</th>
              <th className="text-right py-2 px-1">CMP</th>
              <th className="text-center py-2 px-1">Chg%</th>
              <th className="text-center py-2 px-1">Score</th>
              <th className="text-center py-2 px-1">PE</th>
              <th className="text-center py-2 px-1">Sector</th>
              <th className="text-center py-2 px-1">52W H/L</th>
              <th className="text-right py-2 px-1">RSI</th>
              <th className="text-center py-2 px-1">EMA</th>
              <th className="text-center py-2 px-1">VWAP</th>
              <th className="text-center py-2 px-2">Alerts</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((s, i) => (
              <>
                <tr key={s.sym}
                  onClick={() => setExpandedRow(expandedRow === s.sym ? null : s.sym)}
                  className={`border-b border-border/30 hover:bg-slate-800/30 transition-colors cursor-pointer ${
                    s.recommendation === 'BUY' ? 'bg-green-500/[0.02]' :
                    s.recommendation === 'SELL' ? 'bg-red-500/[0.02]' : ''
                  }`}>
                  <td className="py-1.5 px-2 text-slate-600 font-mono">{i + 1}</td>
                  <td className="py-1.5 px-1">
                    <div className="flex items-center gap-1">
                      <DirectionArrow dir={s.direction} chgPct={s.day_chg_pct} />
                      <span className="font-semibold text-white text-[10px]">{s.sym}</span>
                      {s.top10 && <span className="text-[6px] bg-amber-500/15 text-amber-400 rounded px-1 font-bold">T10</span>}
                    </div>
                    <div className="text-[7px] text-slate-600 pl-3.5">{s.name}</div>
                  </td>
                  <td className="text-center py-1.5 px-1"><RecBadge rec={s.recommendation} /></td>
                  <td className="text-right py-1.5 px-1 font-mono font-semibold text-white text-[9px]">
                    {s.ltp?.toLocaleString('en-IN')}
                  </td>
                  <td className="text-center py-1.5 px-1">
                    <span className={`font-mono font-bold text-[8px] ${s.day_chg_pct > 0 ? 'text-green-400' : s.day_chg_pct < 0 ? 'text-red-400' : 'text-slate-500'}`}>
                      {s.day_chg_pct > 0 ? '+' : ''}{s.day_chg_pct?.toFixed(2)}%
                    </span>
                  </td>
                  <td className="text-center py-1.5 px-1"><ScoreBadge score={s.score} /></td>
                  <td className="text-center py-1.5 px-1 font-mono text-[8px] text-slate-400">{s.pe_ratio || '—'}</td>
                  <td className="text-center py-1.5 px-1"><SectorBadge sector={s.sector} /></td>
                  <td className="text-center py-1.5 px-1 text-[7px] font-mono">
                    {s.high_52w ? (
                      <>
                        <span className="text-green-400/60">{s.high_52w?.toLocaleString('en-IN')}</span>
                        <span className="text-slate-700">/</span>
                        <span className="text-red-400/60">{s.low_52w?.toLocaleString('en-IN')}</span>
                      </>
                    ) : '—'}
                  </td>
                  <td className={`text-right py-1.5 px-1 font-mono ${
                    s.rsi > 60 ? 'text-green-400' : s.rsi < 40 ? 'text-red-400' : 'text-slate-400'
                  }`}>{s.rsi?.toFixed(0)}</td>
                  <td className="text-center py-1.5 px-1">
                    {s.above_ema === true ? <span className="text-green-400">✓</span> :
                     s.above_ema === false ? <span className="text-red-400">✗</span> :
                     <span className="text-slate-600">—</span>}
                  </td>
                  <td className="text-center py-1.5 px-1">
                    {s.above_vwap === true ? <span className="text-green-400">✓</span> :
                     s.above_vwap === false ? <span className="text-red-400">✗</span> :
                     <span className="text-slate-600">—</span>}
                  </td>
                  <td className="text-center py-1.5 px-2">
                    <AlertBadges alerts={s.alerts} />
                  </td>
                </tr>
                {/* Expanded row: full fundamentals + trade levels */}
                {expandedRow === s.sym && (
                  <tr key={`${s.sym}-detail`} className="bg-slate-800/20">
                    <td colSpan={13} className="py-2 px-3">
                      <div className="grid grid-cols-2 gap-3">
                        {/* Left: Fundamentals */}
                        <div className="bg-slate-800/40 rounded-lg p-2.5 space-y-1">
                          <div className="text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-1">Fundamentals</div>
                          <div className="grid grid-cols-3 gap-x-4 gap-y-1 text-[8px]">
                            <div><span className="text-slate-500">PE Ratio:</span> <span className="text-white font-mono">{s.pe_ratio || '—'}</span></div>
                            <div><span className="text-slate-500">PB Ratio:</span> <span className="text-white font-mono">{s.pb_ratio || '—'}</span></div>
                            <div><span className="text-slate-500">EPS:</span> <span className="text-white font-mono">{s.eps ? `₹${s.eps}` : '—'}</span></div>
                            <div><span className="text-slate-500">Market Cap:</span> <span className="text-white font-mono">{formatMCap(s.market_cap_cr)}</span></div>
                            <div><span className="text-slate-500">Div Yield:</span> <span className="text-white font-mono">{s.div_yield ? `${s.div_yield}%` : '—'}</span></div>
                            <div><span className="text-slate-500">Book Value:</span> <span className="text-white font-mono">{s.book_value ? `₹${s.book_value}` : '—'}</span></div>
                            <div><span className="text-slate-500">NIFTY Wt:</span> <span className="text-white font-mono">{s.wt?.toFixed(2)}%</span></div>
                            <div><span className="text-slate-500">Next Earnings:</span> <span className="text-cyan-400 font-mono">{s.next_earnings || '—'}</span></div>
                            <div><span className="text-slate-500">Sector:</span> <span className="text-white">{s.sector || '—'}</span></div>
                          </div>
                        </div>
                        {/* Right: Trade levels */}
                        {s.recommendation !== 'HOLD' && (
                          <div className="bg-slate-800/40 rounded-lg p-2.5 space-y-1">
                            <div className="text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-1">Trade Levels</div>
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[8px]">
                              <div><span className="text-slate-500">Entry:</span> <span className="text-blue-400 font-mono">₹{s.entry_low?.toLocaleString('en-IN')} – ₹{s.entry_high?.toLocaleString('en-IN')}</span></div>
                              <div><span className="text-slate-500">From Entry:</span> <span className={`font-mono ${s.dist_from_entry > 0 ? 'text-green-400' : 'text-red-400'}`}>{s.dist_from_entry > 0 ? '+' : ''}{s.dist_from_entry}%</span></div>
                              <div><span className="text-slate-500">Target:</span> <span className="text-green-400 font-mono">₹{s.target?.toLocaleString('en-IN')} (+{s.target_pct}%)</span></div>
                              <div><span className="text-slate-500">To Target:</span> <span className="text-green-400 font-mono">{s.dist_from_target?.toFixed(1)}% away</span></div>
                              <div><span className="text-slate-500">Stop Loss:</span> <span className="text-red-400 font-mono">₹{s.stop_loss?.toLocaleString('en-IN')} (-{s.sl_pct}%)</span></div>
                              <div><span className="text-slate-500">SL Cushion:</span> <span className="text-red-400 font-mono">{s.dist_from_sl?.toFixed(1)}%</span></div>
                              <div><span className="text-slate-500">R:R:</span> <span className={`font-mono font-bold ${s.rr_ratio >= 1.5 ? 'text-green-400' : 'text-yellow-300'}`}>1:{s.rr_ratio?.toFixed(1)}</span></div>
                              <div><span className="text-slate-500">52W Range:</span> <span className="font-mono text-slate-300">{s.low_52w?.toLocaleString('en-IN')} – {s.high_52w?.toLocaleString('en-IN')}</span></div>
                            </div>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-[8px] text-slate-600 text-center">
        Showing {sorted.length} of {(scorecard || []).length} stocks · Click any row for full details
      </div>
    </div>
  )
}

// ─── Hook: debounce tips so rows don't flicker every 500ms ─────────────────
function useStableTips(tips, delay = 3000) {
  const [stable, setStable] = useState(tips)
  const timer = useRef(null)

  useEffect(() => {
    if (!stable?.scorecard?.length && tips?.scorecard?.length) {
      setStable(tips)
      return
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setStable(tips), delay)
    return () => clearTimeout(timer.current)
  }, [tips, delay])

  return stable
}

// ─── Main StockTips Component ────────────────────────────────────────────────
export default function StockTips() {
  const [subTab, setSubTab] = useState('Intraday Signals')
  const { tips: liveTips, market } = useAlgoStore()
  const tips = useStableTips(liveTips, 3000)
  const movers = tips?.top_movers || {}

  return (
    <div className="space-y-3">
      {/* Overview Bar */}
      <div className="bg-card border border-border rounded-xl p-3">
        <div className="flex items-center justify-between mb-3">
          <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-amber-500 before:rounded">
            Stock Tips & Recommendations
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-[9px]">
              <span className="text-slate-500">NIFTY</span>
              <span className="font-mono font-bold text-white">{market.nifty?.toLocaleString('en-IN')}</span>
              <span className={`font-mono ${market.nifty_change_pct >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                {market.nifty_change_pct >= 0 ? '+' : ''}{market.nifty_change_pct?.toFixed(2)}%
              </span>
            </div>
            <div className="h-4 w-px bg-border" />
            <div className="flex items-center gap-2 text-[9px]">
              <span className="text-slate-500">VIX</span>
              <span className="font-mono text-purple-400">{market.vix?.toFixed(2)}</span>
            </div>
          </div>
        </div>

        {/* Quick Stats */}
        <div className="grid grid-cols-5 gap-2">
          <div className="bg-slate-800/40 rounded-lg p-2 text-center">
            <div className="text-[7px] uppercase tracking-wider text-slate-500 mb-0.5">Mood</div>
            <div className={`text-[12px] font-black ${
              movers.mood === 'BULLISH' ? 'text-green-400' :
              movers.mood === 'BEARISH' ? 'text-red-400' : 'text-yellow-300'
            }`}>{movers.mood || 'NEUTRAL'}</div>
          </div>
          <div className="bg-slate-800/40 rounded-lg p-2 text-center">
            <div className="text-[7px] uppercase tracking-wider text-slate-500 mb-0.5">Avg Score</div>
            <div className="text-[12px] font-black font-mono text-white">{(movers.avg_score || 50).toFixed(1)}</div>
          </div>
          <div className="bg-green-500/5 rounded-lg p-2 text-center border border-green-500/10">
            <div className="text-[7px] uppercase tracking-wider text-green-400/70 mb-0.5">Buy</div>
            <div className="text-[12px] font-black font-mono text-green-400">{movers.buy_count || 0}</div>
          </div>
          <div className="bg-yellow-500/5 rounded-lg p-2 text-center border border-yellow-500/10">
            <div className="text-[7px] uppercase tracking-wider text-yellow-400/70 mb-0.5">Hold</div>
            <div className="text-[12px] font-black font-mono text-yellow-300">{movers.hold_count || 0}</div>
          </div>
          <div className="bg-red-500/5 rounded-lg p-2 text-center border border-red-500/10">
            <div className="text-[7px] uppercase tracking-wider text-red-400/70 mb-0.5">Sell</div>
            <div className="text-[12px] font-black font-mono text-red-400">{movers.sell_count || 0}</div>
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="bg-card border border-border rounded-xl">
        <div className="flex border-b border-border px-3">
          {SUB_TABS.map(t => (
            <button key={t} onClick={() => setSubTab(t)}
              className={`px-4 py-2 text-[10px] font-semibold uppercase tracking-wider border-b-2 transition-colors ${
                subTab === t
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-slate-500 hover:text-slate-300'
              }`}
            >{t}</button>
          ))}
        </div>

        <div className="p-3">
          {subTab === 'Intraday Signals' && <IntradayPanel signals={tips?.intraday_signals} />}
          {subTab === 'Swing Picks' && <SwingPanel picks={tips?.swing_picks} />}
          {subTab === 'Scorecard' && <ScorecardPanel scorecard={tips?.scorecard} />}
        </div>
      </div>
    </div>
  )
}
