import { useAlgoStore } from '../store/algoStore'
import { DataSourceBadge } from './StockGrid'

const ZONES = [
  { label: 'Low VIX', range: '< 14', color: 'text-green-400', bg: 'bg-green-500/10 border-green-500/30', signal: 'CE Favored — Low Fear', min: 0, max: 14 },
  { label: 'Moderate', range: '14–18', color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/30', signal: 'Both CE & PE possible', min: 14, max: 18 },
  { label: 'Elevated', range: '18–22', color: 'text-yellow-400', bg: 'bg-yellow-500/10 border-yellow-500/30', signal: 'PE Favored — Higher Fear', min: 18, max: 22 },
  { label: 'High VIX', range: '22–28', color: 'text-orange-400', bg: 'bg-orange-500/10 border-orange-500/30', signal: 'PE Only — Strong Fear', min: 22, max: 28 },
  { label: 'Danger', range: '> 28', color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/30', signal: 'No Trades — Extreme Risk', min: 28, max: 999 },
]

function GaugeArc({ vix }) {
  const clampedVix = Math.min(Math.max(vix || 14, 0), 40)
  const pct = clampedVix / 40
  const angle = -135 + pct * 270  // -135deg to +135deg arc
  return (
    <div className="relative w-28 h-14 mx-auto overflow-hidden">
      <svg viewBox="0 0 112 56" className="w-full h-full">
        {/* background arc */}
        <path d="M 8 54 A 48 48 0 0 1 104 54" fill="none" stroke="#1e2535" strokeWidth="8" strokeLinecap="round" />
        {/* colored segments */}
        {[
          { color: '#22c55e', d: 'M 8 54 A 48 48 0 0 1 24 18' },
          { color: '#3b82f6', d: 'M 24 18 A 48 48 0 0 1 56 8' },
          { color: '#eab308', d: 'M 56 8 A 48 48 0 0 1 88 18' },
          { color: '#f97316', d: 'M 88 18 A 48 48 0 0 1 104 54' },
        ].map((s, i) => (
          <path key={i} d={s.d} fill="none" stroke={s.color} strokeWidth="4" strokeLinecap="round" opacity="0.4" />
        ))}
        {/* needle */}
        <g transform={`rotate(${angle}, 56, 54)`}>
          <line x1="56" y1="54" x2="56" y2="14" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" />
          <circle cx="56" cy="54" r="3" fill="#f8fafc" />
        </g>
      </svg>
    </div>
  )
}

export default function VIXPanel() {
  const { market, config, algo } = useAlgoStore()
  const vix = market.vix ?? 0
  const activeZone = ZONES.find(z => vix >= z.min && vix < z.max) || ZONES[4]

  const vixOkCE = vix <= config.vix_max_ce
  const vixOkPE = vix >= config.vix_min_pe && vix < 28

  return (
    <div className="bg-card border border-border rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-purple-500 before:rounded">
          India VIX — Fear & Greed
        </div>
        <DataSourceBadge source={algo.data_source} savedAt={algo.last_saved_at} />
      </div>

      <GaugeArc vix={vix} />

      <div className="text-center mt-1 mb-3">
        <div className={`text-3xl font-black font-mono ${activeZone.color}`}>
          {vix?.toFixed(2)}
        </div>
        <div className={`text-[10px] font-semibold mt-0.5 ${activeZone.color}`}>
          {activeZone.signal}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <div className={`rounded-lg border p-2 text-center ${vixOkCE ? 'bg-green-500/10 border-green-500/30' : 'bg-slate-700/20 border-border'}`}>
          <div className="text-[8px] uppercase tracking-wider text-slate-400">CE Zone</div>
          <div className={`font-bold text-sm ${vixOkCE ? 'text-green-400' : 'text-slate-500'}`}>
            {vixOkCE ? '✅' : '✗'} &lt;{config.vix_max_ce}
          </div>
        </div>
        <div className={`rounded-lg border p-2 text-center ${vixOkPE ? 'bg-red-500/10 border-red-500/30' : 'bg-slate-700/20 border-border'}`}>
          <div className="text-[8px] uppercase tracking-wider text-slate-400">PE Zone</div>
          <div className={`font-bold text-sm ${vixOkPE ? 'text-red-400' : 'text-slate-500'}`}>
            {vixOkPE ? '✅' : '✗'} {config.vix_min_pe}–28
          </div>
        </div>
      </div>

      <div className="mt-2 space-y-0.5">
        {ZONES.map(z => (
          <div key={z.label} className={`flex items-center justify-between px-2 py-0.5 rounded text-[9px] ${
            activeZone.label === z.label ? z.bg + ' border' : ''
          }`}>
            <span className={activeZone.label === z.label ? z.color : 'text-slate-500'}>{z.label}</span>
            <span className={activeZone.label === z.label ? z.color : 'text-slate-600'}>{z.range}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
