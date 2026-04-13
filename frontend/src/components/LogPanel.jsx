import { useEffect, useRef } from 'react'
import { useAlgoStore } from '../store/algoStore'

const LEVEL_CLS = {
  INFO: 'text-blue-400',
  WARN: 'text-yellow-400',
  ERROR: 'text-red-400',
  TRADE: 'text-green-400',
  SUCCESS: 'text-green-300',
}

export default function LogPanel() {
  const { logs } = useAlgoStore()
  const containerRef = useRef(null)

  useEffect(() => {
    // Scroll only the log container — not the whole page
    const el = containerRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [logs])

  return (
    <div className="bg-card border border-border rounded-xl p-3 flex flex-col h-full">
      <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-slate-400 before:rounded">
        Activity Log
      </div>
      <div ref={containerRef} className="flex-1 overflow-y-auto font-mono text-[9px] space-y-0.5 max-h-40 pr-1">
        {logs.length === 0 ? (
          <div className="text-slate-600 text-center py-4">No activity yet</div>
        ) : logs.map((log, i) => (
          <div key={i} className="flex gap-2 leading-relaxed">
            <span className="text-slate-600 shrink-0">
              {log.ts ? new Date(log.ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--:--'}
            </span>
            <span className={`shrink-0 font-bold w-12 ${LEVEL_CLS[log.level] || 'text-slate-400'}`}>
              [{log.level || 'LOG'}]
            </span>
            <span className="text-slate-300 flex-1 break-all">{log.message}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
