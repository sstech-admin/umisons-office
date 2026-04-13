import { useState } from 'react'
import { useAlgoStore } from '../store/algoStore'
import { DataSourceBadge } from './StockGrid'

// Columns: added "Lots" and "Capital" columns
const COLS = ['#', 'Type', 'Strike', 'Entry ₹', 'Exit ₹', 'Qty', 'Lots', 'Capital', 'Gross P&L', 'Charges', 'Net P&L', 'Reason', 'Entry Time', 'Exit Time']

/**
 * Parse trade timestamp — handles both:
 *   ISO full:    "2026-03-30T09:27:00.123456"  (new format)
 *   Time-only:   "09:27:00"                    (legacy format)
 * Returns a Date object, or null if unparseable.
 */
function parseTradeTime(raw) {
  if (!raw) return null
  if (raw.includes('T')) {
    const d = new Date(raw)
    return isNaN(d.getTime()) ? null : d
  }
  // Time-only legacy: attach today's date
  const today = new Date()
  const [h = 0, m = 0, s = 0] = raw.split(':').map(Number)
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m, s)
  return isNaN(d.getTime()) ? null : d
}

/**
 * Derive strike from trade — uses t.strike if present, otherwise
 * parses from symbol "NIFTY 22450 PE".
 */
function getStrike(t) {
  if (t.strike) return t.strike
  if (t.symbol) {
    const parts = t.symbol.split(' ')
    const idx = parts.findIndex(p => /^\d{4,6}$/.test(p))
    if (idx !== -1) return parseInt(parts[idx], 10)
  }
  return '—'
}

/**
 * Pure client-side Excel export via SheetJS (window.XLSX loaded from CDN).
 * No backend call needed — works immediately, no server restart required.
 */
function buildAndDownloadExcel(trades) {
  const XLSX = window.XLSX
  if (!XLSX) throw new Error('SheetJS not loaded — please refresh the page')

  const today = new Date().toISOString().slice(0, 10)
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

  // Group trades by date
  const byDate = {}
  trades.forEach(t => {
    const dk = (t.time && t.time.includes('T')) ? t.time.slice(0, 10) : today
    if (!byDate[dk]) byDate[dk] = []
    byDate[dk].push(t)
  })

  const wb = XLSX.utils.book_new()

  Object.keys(byDate).sort().forEach(dateKey => {
    const day     = byDate[dateKey]
    const totGross   = day.reduce((s, t) => s + (t.pnl ?? 0), 0)
    const totCharges = day.reduce((s, t) => s + (t.charges ?? 0), 0)
    const totNet     = day.reduce((s, t) => s + (t.net_pnl ?? t.pnl ?? 0), 0)
    const wins    = day.filter(t => (t.net_pnl ?? t.pnl ?? 0) > 0).length
    const losses  = day.length - wins
    const [y, mo, d] = dateKey.split('-')
    const sheetName  = `${d}-${months[+mo - 1]}-${y}`

    const hdr = ['#','Date','Entry Time','Exit Time','Symbol','Type','Strike',
                 'Entry Rs','Exit Rs','Qty','Lots','Capital Rs',
                 'Gross P&L','Brokerage','STT','Exchange','SEBI','GST','Total Charges','Net P&L',
                 'Exit Reason','Breadth']

    const summary = [
      [`Paper Trading Report — ${sheetName}`],
      [],
      ['Date', dateKey, '', 'Trades', day.length, '', 'W/L', `${wins}W / ${losses}L`,
       '', 'Gross P&L', `${totGross >= 0 ? '+' : ''}${totGross.toFixed(0)}`,
       '', 'Charges', `-${totCharges.toFixed(0)}`,
       '', 'Net P&L', `${totNet >= 0 ? '+' : ''}${totNet.toFixed(0)}`],
      [],
      hdr,
    ]

    const rows = day.map((t, i) => {
      const fmtTime = (raw) => {
        if (!raw) return '—'
        if (raw.includes('T')) {
          const dt = new Date(raw)
          return isNaN(dt) ? raw : dt.toLocaleTimeString('en-IN', { hour12: false })
        }
        return raw
      }
      const entryTs = fmtTime(t.entry_time)
      const exitTs  = fmtTime(t.exit_time ?? t.time)
      let strike = t.strike
      if (!strike && t.symbol) {
        const m = t.symbol.match(/(\d{4,6})/)
        if (m) strike = +m[1]
      }
      const qty    = t.qty ?? 65
      const lots   = Math.ceil(qty / 65) || 1
      const cap    = +(((t.entry_price ?? 0) * qty).toFixed(2))
      const gross  = t.pnl ?? 0
      const cd     = t.charges_detail || {}
      const ttype  = typeof t.type === 'object' ? (t.type?.value ?? '') : (t.type ?? '')
      return [i + 1, dateKey, entryTs, exitTs,
              `NIFTY ${strike ?? ''} ${ttype}`, ttype, strike ?? '',
              t.entry_price ?? 0, t.exit_price ?? 0,
              qty, lots, cap,
              gross,
              cd.brokerage ?? 0, cd.stt ?? 0, cd.exchange ?? 0, cd.sebi ?? 0, cd.gst ?? 0,
              t.charges ?? 0, t.net_pnl ?? gross,
              t.trigger ?? '', t.breadth_at_entry ?? '']
    })

    const ws = XLSX.utils.aoa_to_sheet([...summary, ...rows])
    ws['!cols'] = [4,12,10,10,24,6,10,10,10,5,5,14,10,10,10,10,8,10,10,10,20,14].map(w => ({ wch: w }))
    ws['!freeze'] = { xSplit: 0, ySplit: summary.length }

    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31))
  })

  XLSX.writeFile(wb, `paper_trades_${today}.xlsx`)
}

function ExportButton({ trades }) {
  const [loading, setLoading] = useState(false)
  const [err, setErr]         = useState(null)
  const disabled = !trades || trades.length === 0

  const handleExport = () => {
    if (disabled || loading) return
    setLoading(true)
    setErr(null)
    try {
      buildAndDownloadExcel(trades)
    } catch (e) {
      console.error('Export error', e)
      setErr(e.message || 'Export failed')
      setTimeout(() => setErr(null), 6000)
    } finally {
      setTimeout(() => setLoading(false), 800)
    }
  }

  return (
    <div className="flex flex-col items-end gap-0.5">
      <button
        onClick={handleExport}
        disabled={disabled || loading}
        title={disabled ? 'No trades to export' : 'Download all paper trades as Excel'}
        className="flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-400 text-[9px] font-bold hover:bg-emerald-500/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
      >
        {loading ? '⏳ Saving…' : '📥 Excel'}
      </button>
      {err && (
        <div className="text-[8px] text-red-400 max-w-[220px] text-right leading-tight" title={err}>{err}</div>
      )}
    </div>
  )
}

export default function TradeBook() {
  const { trades, algo } = useAlgoStore()
  const [page, setPage] = useState(0)
  const perPage = 8
  const total = trades.length
  const pages = Math.ceil(total / perPage)
  const slice = [...trades].reverse().slice(page * perPage, page * perPage + perPage)

  const totalGross   = trades.reduce((s, t) => s + (t.pnl ?? 0), 0)
  const totalCharges = trades.reduce((s, t) => s + (t.charges ?? 0), 0)
  const totalPnl     = trades.reduce((s, t) => s + (t.net_pnl ?? t.pnl ?? 0), 0)
  const wins      = trades.filter(t => (t.net_pnl ?? t.pnl ?? 0) > 0).length
  const losses    = trades.filter(t => (t.net_pnl ?? t.pnl ?? 0) < 0).length
  // Total capital deployed across all closed trades
  const totalCapital = trades.reduce((s, t) => s + (t.entry_price ?? 0) * (t.qty ?? 65), 0)

  return (
    <div className="bg-card border border-border rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-indigo-500 before:rounded">
          Paper Trade Book
        </div>
        <div className="flex items-center gap-3">
          <ExportButton trades={trades} />
          <DataSourceBadge source={algo.data_source} savedAt={algo.last_saved_at} />
          <div className="flex items-center gap-2 text-[9px]">
            <span className="text-green-400">W:{wins}</span>
            <span className="text-red-400">L:{losses}</span>
            <span className="text-orange-400/70 font-mono text-[8px]" title="Total Zerodha charges">
              -₹{totalCharges.toFixed(0)}
            </span>
            <span className={`font-bold font-mono ${totalPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
              Net: {totalPnl >= 0 ? '+' : ''}₹{totalPnl.toFixed(0)}
            </span>
          </div>
        </div>
      </div>

      {trades.length === 0 ? (
        <div className="text-center text-slate-600 text-[11px] py-8">
          No paper trades yet — start the algo and wait for confirmation signals
        </div>
      ) : (
        <>
          {/* Capital summary bar */}
          <div className="flex items-center gap-4 mb-2 px-1 py-1.5 rounded-lg bg-slate-800/40 border border-slate-700/30">
            <div className="text-[8px] text-slate-500 uppercase tracking-wider">Session Capital Used</div>
            <div className="font-mono font-bold text-[10px] text-blue-300">
              ₹{totalCapital.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
            <div className="text-[8px] text-slate-600">|</div>
            <div className="text-[8px] text-slate-500">{total} trades ·</div>
            <div className="text-[8px] text-slate-500">
              {trades.reduce((s, t) => s + (Math.ceil((t.qty ?? 65) / 65) || 1), 0)} lots total
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[9px]">
              <thead>
                <tr className="border-b border-border">
                  {COLS.map(c => (
                    <th key={c} className="text-left py-1.5 px-1.5 text-slate-500 uppercase tracking-wider font-semibold whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slice.map((t, i) => {
                  const grossPnl  = t.pnl ?? 0
                  const charges   = t.charges ?? 0
                  const netPnl    = t.net_pnl ?? grossPnl
                  const isWin     = netPnl > 0
                  const qty       = t.qty ?? 65
                  const lots      = Math.ceil(qty / 65) || 1
                  const capital   = (t.entry_price ?? 0) * qty
                  return (
                    <tr key={t.id || i} className="border-b border-border/40 hover:bg-slate-800/30 transition-colors">
                      <td className="py-1.5 px-1.5 text-slate-500">{total - (page * perPage + i)}</td>

                      {/* Type badge */}
                      <td className="py-1.5 px-1.5">
                        <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold ${
                          t.type === 'CE'
                            ? 'bg-green-500/15 text-green-400'
                            : 'bg-red-500/15 text-red-400'
                        }`}>
                          {t.type}
                        </span>
                      </td>

                      {/* Strike */}
                      <td className="py-1.5 px-1.5 font-mono font-semibold text-white">{getStrike(t)}</td>

                      {/* Entry / Exit */}
                      <td className="py-1.5 px-1.5 font-mono text-slate-400">{t.entry_price?.toFixed(2)}</td>
                      <td className="py-1.5 px-1.5 font-mono text-slate-400">{t.exit_price?.toFixed(2) ?? '—'}</td>

                      {/* Qty */}
                      <td className="py-1.5 px-1.5 font-mono text-slate-400">{qty}</td>

                      {/* Lots (qty / 65 for NIFTY — lot size updated Feb 2025) */}
                      <td className="py-1.5 px-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-300 text-[8px] font-bold border border-blue-500/20">
                          {lots}L
                        </span>
                      </td>

                      {/* Capital deployed */}
                      <td className="py-1.5 px-1.5 font-mono text-slate-500 text-[8px]">
                        ₹{(capital / 1000).toFixed(1)}k
                      </td>

                      {/* Gross P&L */}
                      <td className={`py-1.5 px-1.5 font-mono text-[8px] ${grossPnl >= 0 ? 'text-green-400/70' : 'text-red-400/70'}`}>
                        {grossPnl >= 0 ? '+' : ''}₹{grossPnl.toFixed(0)}
                      </td>

                      {/* Charges */}
                      <td className="py-1.5 px-1.5 font-mono text-[8px] text-orange-400/70" title={
                        t.charges_detail
                          ? `Brokerage: ₹${t.charges_detail.brokerage} | STT: ₹${t.charges_detail.stt} | Exchange: ₹${t.charges_detail.exchange} | SEBI: ₹${t.charges_detail.sebi} | GST: ₹${t.charges_detail.gst}`
                          : ''
                      }>
                        -₹{charges.toFixed(0)}
                      </td>

                      {/* Net P&L */}
                      <td className={`py-1.5 px-1.5 font-mono font-bold ${isWin ? 'text-green-400' : 'text-red-400'}`}>
                        {netPnl >= 0 ? '+' : ''}₹{netPnl.toFixed(0)}
                      </td>

                      {/* Reason */}
                      <td className="py-1.5 px-1.5 text-slate-500 max-w-[110px] truncate">{t.trigger ?? t.exit_reason ?? '—'}</td>

                      {/* Entry Time */}
                      <td className="py-1.5 px-1.5 text-slate-500 whitespace-nowrap font-mono">
                        {(() => {
                          const d = parseTradeTime(t.entry_time)
                          return d
                            ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
                            : '—'
                        })()}
                      </td>

                      {/* Exit Time */}
                      <td className="py-1.5 px-1.5 text-slate-500 whitespace-nowrap font-mono">
                        {(() => {
                          const d = parseTradeTime(t.exit_time ?? t.time)
                          return d
                            ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
                            : '—'
                        })()}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="flex items-center justify-between mt-2 text-[9px]">
              <span className="text-slate-500">{total} trades total</span>
              <div className="flex gap-1">
                <button
                  onClick={() => setPage(p => Math.max(0, p - 1))}
                  disabled={page === 0}
                  className="px-2 py-0.5 rounded border border-border text-slate-400 disabled:opacity-30 hover:border-slate-500"
                >←</button>
                <span className="px-2 py-0.5 text-slate-400">{page + 1}/{pages}</span>
                <button
                  onClick={() => setPage(p => Math.min(pages - 1, p + 1))}
                  disabled={page === pages - 1}
                  className="px-2 py-0.5 rounded border border-border text-slate-400 disabled:opacity-30 hover:border-slate-500"
                >→</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
