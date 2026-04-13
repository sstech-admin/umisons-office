import { useState, useMemo } from 'react'
import { useAlgoStore } from '../store/algoStore'

const SECTORS = {
  'RELIANCE': 'Energy', 'ONGC': 'Energy', 'BPCL': 'Energy', 'COALINDIA': 'Energy',
  'HDFCBANK': 'Banking', 'ICICIBANK': 'Banking', 'SBIN': 'Banking', 'AXISBANK': 'Banking',
  'KOTAKBANK': 'Banking', 'INDUSINDBK': 'Banking', 'BANDHANBNK': 'Banking',
  'INFY': 'IT', 'TCS': 'IT', 'WIPRO': 'IT', 'HCLTECH': 'IT', 'TECHM': 'IT', 'LTI': 'IT',
  'HDFC': 'Finance', 'BAJFINANCE': 'Finance', 'BAJAJFINSV': 'Finance', 'SBILIFE': 'Finance',
  'HDFCLIFE': 'Finance', 'ICICIGI': 'Finance',
  'ITC': 'FMCG', 'HINDUNILVR': 'FMCG', 'NESTLEIND': 'FMCG', 'BRITANNIA': 'FMCG', 'DABUR': 'FMCG',
  'LT': 'Infra', 'ADANIPORTS': 'Infra', 'ULTRACEMCO': 'Infra', 'GRASIM': 'Infra',
  'TATACONSUM': 'Infra', 'SHREECEM': 'Infra',
  'TATAMOTORS': 'Auto', 'MARUTI': 'Auto', 'BAJAJ-AUTO': 'Auto', 'EICHERMOT': 'Auto',
  'M&M': 'Auto', 'HEROMOTOCO': 'Auto',
  'SUNPHARMA': 'Pharma', 'DIVISLAB': 'Pharma', 'CIPLA': 'Pharma', 'DRREDDY': 'Pharma',
  'APOLLOHOSP': 'Pharma',
  'JSWSTEEL': 'Metals', 'TATASTEEL': 'Metals', 'HINDALCO': 'Metals',
  'POWERGRID': 'Utility', 'NTPC': 'Utility', 'TATAPOWER': 'Utility',
  'TITAN': 'Consumer', 'ASIANPAINT': 'Consumer',
}

// Reusable data source badge — exported so other screens can import it
export function DataSourceBadge({ source, savedAt }) {
  if (!source || source === 'none') return null
  const cfg = {
    live:       { dot: 'bg-green-400',  text: 'text-green-400',  border: 'border-green-500/30',  bg: 'bg-green-500/10',  label: '● LIVE'       },
    ws_open:    { dot: 'bg-blue-400',   text: 'text-blue-400',   border: 'border-blue-500/30',   bg: 'bg-blue-500/10',   label: '● WS OPEN'    },
    last_close: { dot: 'bg-yellow-300', text: 'text-yellow-300', border: 'border-yellow-500/30', bg: 'bg-yellow-500/10', label: '● LAST CLOSE' },
  }[source] ?? { dot: 'bg-slate-500', text: 'text-slate-500', border: 'border-border', bg: '', label: '● —' }

  let sub = ''
  if (savedAt) {
    try {
      sub = new Date(savedAt).toLocaleString('en-IN', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true,
      })
    } catch {}
  }

  return (
    <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[9px] font-bold ${cfg.bg} ${cfg.border} ${cfg.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
      {sub && <span className="font-normal opacity-70 ml-0.5">· {sub}</span>}
    </div>
  )
}

export default function StockGrid() {
  const { market, algo } = useAlgoStore()
  const [filter, setFilter] = useState('ALL')
  const stocks = market.stocks || {}

  const entries = useMemo(() => {
    return Object.entries(stocks)
      .map(([sym, d]) => ({
        sym,
        wt:   d.wt     ?? 0,      // backend sends: wt
        chg:  d.chgPct ?? 0,      // backend sends: chgPct
        ltp:  d.ltp    ?? 0,
        name: d.name   ?? sym,
        sector: SECTORS[sym] || 'Other',
        dir:  d.dir    ?? 'flat', // backend sends: dir ('up' | 'down' | 'flat')
      }))
      .filter(s => filter === 'ALL' || s.sector === filter || filter === s.dir.toUpperCase())
      .sort((a, b) => b.wt - a.wt)
  }, [stocks, filter])

  const sectors = ['ALL', ...new Set(Object.values(SECTORS))]
  const advCount = Object.values(stocks).filter(s => s.dir === 'up').length
  const decCount = Object.values(stocks).filter(s => s.dir === 'down').length
  const hasData  = Object.keys(stocks).length > 0

  return (
    <div className="bg-card border border-border rounded-xl p-3">
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-amber-500 before:rounded">
          NIFTY 50 Stocks
        </div>
        <div className="flex items-center gap-2">
          <DataSourceBadge source={algo.data_source} savedAt={algo.last_saved_at} />
          {hasData && (
            <div className="flex items-center gap-1.5 text-[9px]">
              <span className="text-green-400 font-mono">↑ {advCount}</span>
              <span className="text-red-400 font-mono">↓ {decCount}</span>
              <span className="text-slate-500 font-mono">– {50 - advCount - decCount}</span>
            </div>
          )}
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 flex-wrap mb-2">
        {['ALL', 'UP', 'DOWN'].map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-2 py-0.5 rounded text-[9px] font-semibold border transition-colors ${
              filter === f
                ? f === 'UP'   ? 'bg-green-500/20 text-green-400 border-green-500/40'
                : f === 'DOWN' ? 'bg-red-500/20 text-red-400 border-red-500/40'
                               : 'bg-blue-500/20 text-blue-400 border-blue-500/40'
                : 'bg-transparent text-slate-500 border-border hover:border-slate-500'
            }`}
          >
            {f}
          </button>
        ))}
        {sectors.filter(s => s !== 'ALL').map(s => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-2 py-0.5 rounded text-[9px] font-semibold border transition-colors ${
              filter === s
                ? 'bg-purple-500/20 text-purple-400 border-purple-500/40'
                : 'bg-transparent text-slate-500 border-border hover:border-slate-500'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Empty states */}
      {!hasData ? (
        <div className="text-center text-slate-600 text-[10px] py-8">
          {algo.data_source === 'none'
            ? '⏳ Connect Zerodha to load stock prices'
            : '⚠ No stock data received yet'}
        </div>
      ) : entries.length === 0 ? (
        <div className="text-center text-slate-600 text-[10px] py-4">No stocks match this filter</div>
      ) : (
        /* Stock grid */
        <div className="grid grid-cols-5 gap-1 max-h-[340px] overflow-y-auto pr-1 custom-scrollbar">
          {entries.map(s => (
            <div
              key={s.sym}
              className={`rounded-lg p-1.5 border text-center transition-colors ${
                s.dir === 'up'
                  ? 'bg-green-500/8 border-green-500/25'
                  : s.dir === 'down'
                  ? 'bg-red-500/8 border-red-500/25'
                  : 'bg-slate-800/40 border-border'
              }`}
            >
              <div className={`text-[8px] font-bold leading-tight truncate ${
                s.dir === 'up' ? 'text-green-300' : s.dir === 'down' ? 'text-red-300' : 'text-slate-400'
              }`}>
                {s.sym}
              </div>
              <div className="font-mono text-[9px] text-slate-300 mt-0.5 truncate">
                {s.ltp > 0 ? `₹${s.ltp.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '—'}
              </div>
              <div className={`font-mono font-bold text-[9px] ${
                s.chg > 0 ? 'text-green-400' : s.chg < 0 ? 'text-red-400' : 'text-slate-500'
              }`}>
                {s.chg > 0 ? '+' : ''}{s.chg.toFixed(2)}%
              </div>
              <div className="text-[7px] text-slate-600">{s.wt.toFixed(2)}%</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
