import { useMemo } from 'react'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from 'recharts'
import { useAlgoStore } from '../store/algoStore'

const CustomTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-card border border-border rounded-lg px-3 py-2 text-xs">
      <div className="text-blue-400 font-mono font-bold">
        ₹{payload[0]?.value?.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
      </div>
    </div>
  )
}

// Format an ISO timestamp → "26 Mar, 3:45 PM"
function fmtSavedAt(iso) {
  if (!iso) return null
  try {
    const d = new Date(iso)
    return d.toLocaleString('en-IN', {
      day: '2-digit', month: 'short',
      hour: '2-digit', minute: '2-digit', hour12: true,
    })
  } catch { return null }
}

export default function PriceChart() {
  const { market, algo, trades } = useAlgoStore()

  const data = useMemo(() =>
    (market.price_history || []).map((p, i) => ({ i, price: parseFloat(p.toFixed(2)) })),
    [market.price_history]
  )

  const domainMin = data.length ? Math.min(...data.map(d => d.price)) - 20 : 22000
  const domainMax = data.length ? Math.max(...data.map(d => d.price)) + 20 : 23000
  const chg = market.nifty_change_pct ?? 0
  const savedLabel = fmtSavedAt(algo?.last_saved_at)

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="flex justify-between items-start mb-3">
        <div>
          <div className="font-bold text-[15px]">NIFTY 50 — Live Price</div>
          <div className="text-[10px] mt-0.5">
            { algo?.data_source === 'live'
              ? <span className="text-green-400">📡 Zerodha Live Feed</span>
              : algo?.data_source === 'ws_open'
                ? <span className="text-blue-400">
                    🔵 Zerodha WS Connected{savedLabel ? ` · market closed · ${savedLabel}` : ' · market closed'}
                  </span>
                : algo?.data_source === 'last_close'
                  ? <span className="text-yellow-300">
                      🟡 Last close data{savedLabel ? ` · ${savedLabel}` : ''}
                    </span>
                  : <span className="text-slate-500">⏳ Connect Zerodha to load market data</span>
            }
          </div>
        </div>
        <div className="flex gap-5 text-[10px]">
          {[['H', market.nifty_high], ['L', market.nifty_low], ['O', market.nifty_open]].map(([k, v]) => (
            <span key={k} className="text-slate-500">{k}: <b className="text-white font-mono">{v?.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</b></span>
          ))}
        </div>
      </div>
      <ResponsiveContainer width="100%" height={180}>
        <AreaChart data={data} margin={{ top: 5, right: 5, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="priceGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%"  stopColor="#3b82f6" stopOpacity={0.3} />
              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e2535" />
          <XAxis dataKey="i" hide />
          <YAxis domain={[domainMin, domainMax]} hide />
          <Tooltip content={<CustomTooltip />} />
          <Area
            type="monotone" dataKey="price" stroke="#3b82f6" strokeWidth={2}
            fill="url(#priceGrad)" dot={false} activeDot={{ r: 4, fill: '#3b82f6' }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
