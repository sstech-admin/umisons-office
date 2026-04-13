import { useState, useEffect, useCallback } from 'react'
import { useAlgoStore } from '../store/algoStore'

/**
 * ManualTrader — manually enter / exit paper positions via REST API.
 * When Zerodha is live, it auto-fetches the real NFO option LTP from Zerodha
 * and pre-fills the premium input so trades use actual market prices.
 */
export default function ManualTrader() {
  const { market, algo } = useAlgoStore()

  const nifty     = market.nifty || 22500
  const atmStrike = Math.round(nifty / 50) * 50
  const isLive    = algo.data_source === 'live'

  // Both CE and PE use ATM strike — buy ATM Call (CE) or ATM Put (PE)
  const [ceStrike,  setCeStrike]  = useState(atmStrike)
  const [peStrike,  setPeStrike]  = useState(atmStrike)
  const [cePremium, setCePremium] = useState(120)
  const [pePremium, setPePremium] = useState(120)
  const [ceFetching, setCeFetching] = useState(false)  // LTP fetch in progress
  const [peFetching, setPeFetching] = useState(false)
  const [busy,  setBusy]  = useState(null)   // 'CE_BUY'|'CE_EXIT'|'PE_BUY'|'PE_EXIT'|null
  const [flash, setFlash] = useState(null)   // { msg, ok }

  // ── Fetch live option LTP from Zerodha ──────────────────────────────────────
  const fetchOptionLTP = useCallback(async (strike, type) => {
    if (!isLive) return null
    try {
      const r = await fetch(`/api/strategy/option-ltp?strike=${strike}&type=${type}`)
      if (!r.ok) return null
      const data = await r.json()
      return data.ltp ?? null
    } catch {
      return null
    }
  }, [isLive])

  // Fetch CE premium when CE strike changes (and Zerodha is live)
  useEffect(() => {
    let cancelled = false
    if (isLive) {
      setCeFetching(true)
      fetchOptionLTP(ceStrike, 'CE').then(ltp => {
        if (!cancelled && ltp !== null) setCePremium(parseFloat(ltp.toFixed(2)))
        setCeFetching(false)
      })
    }
    return () => { cancelled = true }
  }, [ceStrike, isLive]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch PE premium when PE strike changes (and Zerodha is live)
  useEffect(() => {
    let cancelled = false
    if (isLive) {
      setPeFetching(true)
      fetchOptionLTP(peStrike, 'PE').then(ltp => {
        if (!cancelled && ltp !== null) setPePremium(parseFloat(ltp.toFixed(2)))
        setPeFetching(false)
      })
    }
    return () => { cancelled = true }
  }, [peStrike, isLive]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-refresh ATM strike when NIFTY changes
  useEffect(() => {
    const atm = Math.round(nifty / 50) * 50
    setCeStrike(atm)
    setPeStrike(atm)
  }, [atmStrike]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Live premium sync every 1 second ──────────────────────────────────────
  // When a position is open: mirror its live LTP from WebSocket state (updates ~500ms)
  // When no position: poll /api/strategy/option-ltp every second (Zerodha live only)
  useEffect(() => {
    if (!isLive) return
    const tick = setInterval(async () => {
      // CE
      if (algo.open_ce) {
        // Position is open — use WebSocket-synced LTP directly
        const ltp = algo.open_ce.ltp
        if (ltp && ltp > 0) setCePremium(parseFloat(ltp.toFixed(2)))
      } else {
        // No open CE position — poll live price for pre-fill
        const ltp = await fetchOptionLTP(ceStrike, 'CE')
        if (ltp !== null) setCePremium(parseFloat(ltp.toFixed(2)))
      }
      // PE
      if (algo.open_pe) {
        const ltp = algo.open_pe.ltp
        if (ltp && ltp > 0) setPePremium(parseFloat(ltp.toFixed(2)))
      } else {
        const ltp = await fetchOptionLTP(peStrike, 'PE')
        if (ltp !== null) setPePremium(parseFloat(ltp.toFixed(2)))
      }
    }, 1000)
    return () => clearInterval(tick)
  }, [isLive, ceStrike, peStrike, algo.open_ce, algo.open_pe, fetchOptionLTP])

  /* ── helpers ─────────────────────────────────────────────────── */
  const showFlash = (msg, ok = true) => {
    setFlash({ msg, ok })
    setTimeout(() => setFlash(null), 3500)
  }

  const postJSON = async (url, body) => {
    const res = await fetch(url, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    })
    if (!res.ok) {
      const txt = await res.text()
      throw new Error(txt || res.statusText)
    }
    return res.json()
  }

  /* ── entry ───────────────────────────────────────────────────── */
  const handleEntry = async (type) => {
    const key = `${type}_BUY`
    setBusy(key)
    try {
      const strike  = type === 'CE' ? Number(ceStrike)  : Number(peStrike)
      const premium = type === 'CE' ? Number(cePremium) : Number(pePremium)
      await postJSON('/api/strategy/manual/entry', { trade_type: type, strike, premium })
      showFlash(`✓ ${type} entry executed — NIFTY ${strike} @ ₹${premium}`, true)
    } catch (e) {
      showFlash(`✗ Entry failed: ${e.message}`, false)
    } finally {
      setBusy(null)
    }
  }

  /* ── exit ────────────────────────────────────────────────────── */
  const handleExit = async (type) => {
    const key = `${type}_EXIT`
    setBusy(key)
    try {
      await postJSON('/api/strategy/manual/exit', { trade_type: type })
      showFlash(`✓ ${type} position exited`, true)
    } catch (e) {
      showFlash(`✗ Exit failed: ${e.message}`, false)
    } finally {
      setBusy(null)
    }
  }

  const hasOpenCE = !!algo.open_ce
  const hasOpenPE = !!algo.open_pe

  return (
    <div className="bg-card border border-border rounded-xl p-3">

      {/* ── Header ───────────────────────────────────────────────── */}
      <div className="flex items-center justify-between mb-3">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5
                        before:content-[''] before:w-0.5 before:h-3 before:bg-amber-500 before:rounded">
          Manual Paper Trade
        </div>
        <div className="flex items-center gap-2 text-[10px]">
          <span className="text-slate-500">NIFTY</span>
          <span className="font-bold font-mono text-blue-400">
            {nifty.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
          <span className="text-slate-600 text-[9px]">ATM {atmStrike}</span>
        </div>
      </div>

      {/* ── Flash message ────────────────────────────────────────── */}
      {flash && (
        <div className={`mb-3 px-3 py-2 rounded-lg text-[10px] font-semibold border ${
          flash.ok
            ? 'bg-green-500/10 border-green-500/30 text-green-400'
            : 'bg-red-500/10 border-red-500/30 text-red-400'
        }`}>
          {flash.msg}
        </div>
      )}

      {/* ── Two-column trade cards ───────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3">

        {/* CE Card */}
        <div className="rounded-xl border border-green-500/20 bg-green-500/5 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 border border-green-500/30">
              📗 ATM Call (CE)
            </span>
            {hasOpenCE && (
              <span className={`text-[9px] font-bold font-mono ${(algo.open_ce?.pnl ?? 0) >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                {(algo.open_ce?.pnl ?? 0) >= 0 ? '+' : ''}₹{(algo.open_ce?.pnl ?? 0).toFixed(0)}
              </span>
            )}
          </div>

          {/* Inputs */}
          <div className="grid grid-cols-2 gap-1.5 mb-2">
            <div>
              <div className="text-[8px] text-slate-500 mb-0.5">STRIKE</div>
              <input
                type="number" step={50} value={ceStrike}
                onChange={e => setCeStrike(parseInt(e.target.value, 10) || atmStrike)}
                className="w-full bg-slate-800/60 border border-border rounded px-2 py-1
                           text-[10px] font-mono text-white focus:outline-none focus:border-blue-500/50"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[8px] text-slate-500">PREMIUM ₹</span>
                {isLive && (
                  <button
                    onClick={() => {
                      setCeFetching(true)
                      fetchOptionLTP(ceStrike, 'CE').then(ltp => {
                        if (ltp !== null) setCePremium(parseFloat(ltp.toFixed(2)))
                        setCeFetching(false)
                      })
                    }}
                    disabled={ceFetching}
                    className="text-[7px] text-blue-400 hover:text-blue-300 disabled:opacity-40"
                    title="Refresh live Zerodha price"
                  >
                    {ceFetching ? '…' : '↻ live'}
                  </button>
                )}
              </div>
              <input
                type="number" step={0.05} min={0.05} value={cePremium}
                onChange={e => setCePremium(parseFloat(e.target.value) || 0)}
                className={`w-full bg-slate-800/60 border rounded px-2 py-1
                           text-[10px] font-mono text-white focus:outline-none
                           ${ceFetching ? 'border-blue-500/50 animate-pulse' : isLive ? 'border-green-500/40 focus:border-green-500/60' : 'border-border focus:border-blue-500/50'}`}
              />
              {isLive && <div className="text-[7px] text-green-500/70 mt-0.5">● live · updates every sec</div>}
            </div>
          </div>

          {/* Open position info */}
          {hasOpenCE && algo.open_ce && (
            <div className="mb-2 rounded-lg bg-slate-800/50 p-1.5 grid grid-cols-3 gap-1 text-center text-[8px]">
              <div><div className="text-slate-500">Entry</div><div className="font-mono text-slate-300">₹{algo.open_ce.entry?.toFixed(0)}</div></div>
              <div><div className="text-slate-500">LTP</div><div className="font-mono font-bold text-white">₹{algo.open_ce.ltp?.toFixed(0)}</div></div>
              <div><div className="text-slate-500">Strike</div><div className="font-mono text-slate-300">{algo.open_ce.strike}</div></div>
            </div>
          )}

          {/* Buttons */}
          <div className={`grid gap-1.5 ${hasOpenCE ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <button
              onClick={() => handleEntry('CE')}
              disabled={!!busy}
              className="py-1.5 rounded-lg text-[10px] font-bold border transition-all disabled:opacity-40
                         bg-green-500/15 text-green-400 border-green-500/40 hover:bg-green-500/25"
            >
              {busy === 'CE_BUY' ? '⏳' : hasOpenCE ? '↺ Re-enter' : '🟢 Enter CE'}
            </button>
            {hasOpenCE && (
              <button
                onClick={() => handleExit('CE')}
                disabled={!!busy}
                className="py-1.5 rounded-lg text-[10px] font-bold border transition-all disabled:opacity-40
                           bg-orange-500/15 text-orange-400 border-orange-500/40 hover:bg-orange-500/25"
              >
                {busy === 'CE_EXIT' ? '⏳' : '✕ Exit CE'}
              </button>
            )}
          </div>
        </div>

        {/* PE Card */}
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30">
              📕 ATM Put (PE)
            </span>
            {hasOpenPE && (
              <span className={`text-[9px] font-bold font-mono ${(algo.open_pe?.pnl ?? 0) >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                {(algo.open_pe?.pnl ?? 0) >= 0 ? '+' : ''}₹{(algo.open_pe?.pnl ?? 0).toFixed(0)}
              </span>
            )}
          </div>

          {/* Inputs */}
          <div className="grid grid-cols-2 gap-1.5 mb-2">
            <div>
              <div className="text-[8px] text-slate-500 mb-0.5">STRIKE</div>
              <input
                type="number" step={50} value={peStrike}
                onChange={e => setPeStrike(parseInt(e.target.value, 10) || atmStrike)}
                className="w-full bg-slate-800/60 border border-border rounded px-2 py-1
                           text-[10px] font-mono text-white focus:outline-none focus:border-blue-500/50"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[8px] text-slate-500">PREMIUM ₹</span>
                {isLive && (
                  <button
                    onClick={() => {
                      setPeFetching(true)
                      fetchOptionLTP(peStrike, 'PE').then(ltp => {
                        if (ltp !== null) setPePremium(parseFloat(ltp.toFixed(2)))
                        setPeFetching(false)
                      })
                    }}
                    disabled={peFetching}
                    className="text-[7px] text-blue-400 hover:text-blue-300 disabled:opacity-40"
                    title="Refresh live Zerodha price"
                  >
                    {peFetching ? '…' : '↻ live'}
                  </button>
                )}
              </div>
              <input
                type="number" step={0.05} min={0.05} value={pePremium}
                onChange={e => setPePremium(parseFloat(e.target.value) || 0)}
                className={`w-full bg-slate-800/60 border rounded px-2 py-1
                           text-[10px] font-mono text-white focus:outline-none
                           ${peFetching ? 'border-blue-500/50 animate-pulse' : isLive ? 'border-red-500/40 focus:border-red-500/60' : 'border-border focus:border-blue-500/50'}`}
              />
              {isLive && <div className="text-[7px] text-green-500/70 mt-0.5">● live · updates every sec</div>}
            </div>
          </div>

          {/* Open position info */}
          {hasOpenPE && algo.open_pe && (
            <div className="mb-2 rounded-lg bg-slate-800/50 p-1.5 grid grid-cols-3 gap-1 text-center text-[8px]">
              <div><div className="text-slate-500">Entry</div><div className="font-mono text-slate-300">₹{algo.open_pe.entry?.toFixed(0)}</div></div>
              <div><div className="text-slate-500">LTP</div><div className="font-mono font-bold text-white">₹{algo.open_pe.ltp?.toFixed(0)}</div></div>
              <div><div className="text-slate-500">Strike</div><div className="font-mono text-slate-300">{algo.open_pe.strike}</div></div>
            </div>
          )}

          {/* Buttons */}
          <div className={`grid gap-1.5 ${hasOpenPE ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <button
              onClick={() => handleEntry('PE')}
              disabled={!!busy}
              className="py-1.5 rounded-lg text-[10px] font-bold border transition-all disabled:opacity-40
                         bg-red-500/15 text-red-400 border-red-500/40 hover:bg-red-500/25"
            >
              {busy === 'PE_BUY' ? '⏳' : hasOpenPE ? '↺ Re-enter' : '🔴 Enter PE'}
            </button>
            {hasOpenPE && (
              <button
                onClick={() => handleExit('PE')}
                disabled={!!busy}
                className="py-1.5 rounded-lg text-[10px] font-bold border transition-all disabled:opacity-40
                           bg-orange-500/15 text-orange-400 border-orange-500/40 hover:bg-orange-500/25"
              >
                {busy === 'PE_EXIT' ? '⏳' : '✕ Exit PE'}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-2 text-[8px] text-slate-600 text-center">
        {isLive
          ? '📡 Premiums fetched from Zerodha NFO live feed — paper trades only'
          : 'Paper trades only — connect Zerodha to use live option prices'}
      </div>
    </div>
  )
}
