import { useMemo } from 'react'
import { BarChart, Bar, ReferenceLine, ResponsiveContainer, Tooltip, Cell, YAxis } from 'recharts'
import { useAlgoStore } from '../store/algoStore'

export default function VolumeChart() {
  const { market } = useAlgoStore()

  const data = useMemo(() =>
    (market.vol_history || []).map((v, i) => ({ i, flow: parseFloat(v.toFixed(1)) })),
    [market.vol_history]
  )

  const flowScore = market.flow_score || 0
  const buyPressure = market.buy_pressure ?? 50
  const flowColor = flowScore >= 20 ? 'text-green-400' : flowScore <= -20 ? 'text-red-400' : 'text-slate-500'

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="flex justify-between items-center mb-2">
        <div className="font-bold text-[13px]">Buy Pressure — Order Book Flow</div>
        <div className="flex items-center gap-2 text-[10px]">
          <span className="w-3 h-1.5 bg-blue-500 rounded inline-block opacity-80" />
          <span className="text-slate-500">Buy {buyPressure.toFixed(0)}%</span>
          <span className={`ml-2 font-bold ${flowColor}`}>
            Flow: {flowScore > 0 ? '+' : ''}{flowScore.toFixed(0)}
          </span>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={80}>
        <BarChart data={data} margin={{ top: 0, right: 0, bottom: 0, left: 0 }} barCategoryGap="1%">
          <YAxis domain={[-80, 80]} hide />
          <ReferenceLine y={0} stroke="#475569" strokeWidth={1} />
          <ReferenceLine y={20} stroke="#22c55e" strokeDasharray="3 3" strokeWidth={0.5} opacity={0.4} />
          <ReferenceLine y={-20} stroke="#ef4444" strokeDasharray="3 3" strokeWidth={0.5} opacity={0.4} />
          <Tooltip
            content={({ active, payload }) =>
              active && payload?.length ? (
                <div className="bg-card border border-border rounded px-2 py-1 text-[10px]">
                  <span className={payload[0].value >= 20 ? 'text-green-400' : payload[0].value <= -20 ? 'text-red-400' : 'text-slate-400'}>
                    Flow: {payload[0].value > 0 ? '+' : ''}{payload[0].value?.toFixed(0)}
                  </span>
                </div>
              ) : null
            }
          />
          <Bar dataKey="flow" radius={[1, 1, 0, 0]}>
            {data.map((entry, i) => (
              <Cell
                key={i}
                fill={
                  entry.flow >= 20 ? 'rgba(34,197,94,0.7)'
                    : entry.flow <= -20 ? 'rgba(239,68,68,0.7)'
                    : entry.flow > 0 ? 'rgba(34,197,94,0.25)'
                    : entry.flow < 0 ? 'rgba(239,68,68,0.25)'
                    : 'rgba(59,130,246,0.15)'
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
