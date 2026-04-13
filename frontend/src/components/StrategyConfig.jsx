import { useState } from 'react'
import { useAlgoStore } from '../store/algoStore'

/* ── Tiny primitives ─────────────────────────────────────────────────────── */

function Slider({ label, min, max, step, value, onChange, unit = '', hint }) {
  return (
    <div>
      <div className="flex justify-between items-center mb-0.5">
        <label className="text-[9px] uppercase tracking-wider text-slate-400">{label}</label>
        <span className="text-[10px] font-bold font-mono text-blue-400">{value}{unit}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        className="w-full h-1 accent-blue-500 cursor-pointer"
      />
      {hint && <div className="text-[8px] text-slate-600 mt-0.5">{hint}</div>}
    </div>
  )
}

function Toggle({ label, value, onChange, hint }) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <div className="text-[9px] uppercase tracking-wider text-slate-400">{label}</div>
        {hint && <div className="text-[8px] text-slate-600">{hint}</div>}
      </div>
      <button
        onClick={() => onChange(!value)}
        className={`w-10 h-5 rounded-full border transition-all relative ${
          value
            ? 'bg-blue-500/30 border-blue-500/50'
            : 'bg-slate-800 border-border'
        }`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full transition-all ${
          value ? 'left-5 bg-blue-400' : 'left-0.5 bg-slate-500'
        }`} />
      </button>
    </div>
  )
}

function SectionLabel({ icon, title, color = 'text-slate-500' }) {
  return (
    <div className={`text-[8px] uppercase tracking-widest font-bold ${color} flex items-center gap-1 pt-1`}>
      <span>{icon}</span> {title}
    </div>
  )
}

/* ── Main component ──────────────────────────────────────────────────────── */

export default function StrategyConfig() {
  const { config, algo } = useAlgoStore()
  const [local, setLocal] = useState(null)
  const [saved, setSaved] = useState(false)
  const [busy,  setBusy]  = useState(false)
  const [error, setError] = useState(null)

  const cfg    = local ?? config
  const update = (key, val) => setLocal(prev => ({ ...(prev ?? config), [key]: val }))
  const dirty  = local !== null

  /* ── Save ──────────────────────────────────────────────────────────────── */
  const handleSave = async () => {
    if (!local) return
    try {
      const res = await fetch('/api/strategy/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(local),
      })
      if (!res.ok) throw new Error(await res.text())
      setSaved(true); setTimeout(() => setSaved(false), 2000)
      setLocal(null)
    } catch (e) {
      setError(`Save failed: ${e.message}`)
      setTimeout(() => setError(null), 4000)
    }
  }

  /* ── Start / Stop ──────────────────────────────────────────────────────── */
  const handleStartStop = async () => {
    setBusy(true); setError(null)
    try {
      if (algo.running) {
        const res = await fetch('/api/strategy/stop', { method: 'POST' })
        if (!res.ok) throw new Error(await res.text())
      } else {
        const activeCfg = local ?? config
        const res = await fetch('/api/strategy/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ config: activeCfg }),
        })
        if (!res.ok) throw new Error(await res.text())
        if (local) setLocal(null)
      }
    } catch (e) {
      setError(`${algo.running ? 'Stop' : 'Start'} failed: ${e.message}`)
      setTimeout(() => setError(null), 5000)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-card border border-border rounded-xl p-3">

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between mb-3">
        <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5
                        before:content-[''] before:w-0.5 before:h-3 before:bg-orange-500 before:rounded">
          Strategy Config
        </div>
        <div className="flex items-center gap-2">
          {algo.running && (
            <span className="text-[8px] text-emerald-400 font-bold animate-pulse">● RUNNING</span>
          )}
          <button
            onClick={handleStartStop} disabled={busy}
            className={`px-3 py-1 rounded-lg text-[10px] font-bold border transition-all
              ${algo.running
                ? 'bg-red-500/15 text-red-400 border-red-500/40 hover:bg-red-500/25'
                : 'bg-green-500/15 text-green-400 border-green-500/40 hover:bg-green-500/25'}
              disabled:opacity-50`}
          >
            {busy ? '⏳' : algo.running ? '⏹ Stop Algo' : '▶ Start Algo'}
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-2 px-2 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[9px] text-red-400">
          ⚠ {error}
        </div>
      )}

      <div className="space-y-3">

        {/* ── Volume Flow Strategy ──────────────────────────────────── */}
        <SectionLabel icon="📊" title="Volume Flow Signal (Primary)" color="text-amber-500/80" />
        <div className="bg-amber-500/5 border border-amber-500/15 rounded-lg p-2 space-y-2">
          <div className="text-[8px] text-slate-500">
            Tracks price direction + buy/sell pressure across all 50 NIFTY stocks.
            CE when flow ≥ +20 &amp; 20+ stocks up. PE when flow ≤ -20 &amp; 20+ stocks down.
            {cfg.max_trades_per_day === 0 ? 'Unlimited' : `Max ${cfg.max_trades_per_day}`} trades/day with {(cfg.cooldown_seconds/60).toFixed(0)} min cooldown.
          </div>
        </div>

        {/* ── LAYER 2 + 3: NIFTY Momentum ──────────────────────────────── */}
        <SectionLabel icon="📈" title="NIFTY Momentum Filters" color="text-blue-400/80" />
        <div className="bg-blue-500/5 border border-blue-500/15 rounded-lg p-2 space-y-2">
          <div className="text-[8px] text-slate-500">
            NIFTY must show actual trend direction — EMA confirmation + minimum point move from open.
          </div>
          <Slider
            label="Min intraday move from open"
            min={10} max={100} step={5}
            value={cfg.nifty_min_move_pts ?? 15}
            onChange={v => update('nifty_min_move_pts', v)}
            unit=" pts"
            hint="Filters flat/sideways days — only trade when NIFTY has actually moved"
          />
        </div>

        {/* ── LAYER 4: VIX ─────────────────────────────────────────────── */}
        <SectionLabel icon="⚡" title="VIX Filter" color="text-purple-400/80" />
        <div className="bg-purple-500/5 border border-purple-500/15 rounded-lg p-2 space-y-2">
          <Slider
            label="VIX Max (CE trades)"
            min={12} max={25} step={0.5}
            value={cfg.vix_max_ce ?? 18}
            onChange={v => update('vix_max_ce', v)}
            hint="Only buy Calls when fear is low (VIX below this)"
          />
          <Slider
            label="VIX Min (PE trades)"
            min={10} max={22} step={0.5}
            value={cfg.vix_min_pe ?? 14}
            onChange={v => update('vix_min_pe', v)}
            hint="Only buy Puts when there's some fear in the market"
          />
          <Slider
            label="VIX Max (PE trades)"
            min={25} max={50} step={1}
            value={cfg.vix_max_pe ?? 35}
            onChange={v => update('vix_max_pe', v)}
            hint="Block PE entries above this VIX — was hard-coded at 28, now configurable"
          />
        </div>

        {/* ── LAYER 4b: Breadth ─────────────────────────────────────────── */}
        <SectionLabel icon="📊" title="Full Breadth (Secondary)" color="text-teal-400/80" />
        <div className="bg-teal-500/5 border border-teal-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Enable breadth filter"
            value={cfg.use_breadth_filter ?? true}
            onChange={v => update('use_breadth_filter', v)}
            hint="All 50 stocks weighted A/D ratio must confirm direction"
          />
          {(cfg.use_breadth_filter ?? true) && (<>
            <Slider
              label="CE breadth threshold"
              min={50} max={80} step={1}
              value={cfg.breadth_ce_min ?? 45}
              onChange={v => update('breadth_ce_min', v)}
              unit="%" hint="Weighted advance % required for CE"
            />
            <Slider
              label="PE breadth threshold"
              min={50} max={80} step={1}
              value={cfg.breadth_pe_min ?? 45}
              onChange={v => update('breadth_pe_min', v)}
              unit="%" hint="Weighted decline % required for PE"
            />
          </>)}
        </div>

        {/* ── LAYER 6: RSI Filter ──────────────────────────────────────── */}
        <SectionLabel icon="📉" title="RSI Momentum Filter (Layer 6)" color="text-cyan-400/80" />
        <div className="bg-cyan-500/5 border border-cyan-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Enable RSI filter"
            value={cfg.use_rsi_filter ?? true}
            onChange={v => update('use_rsi_filter', v)}
            hint="RSI(14) must confirm trend direction before entry"
          />
          {(cfg.use_rsi_filter ?? true) && (<>
            <Slider
              label="RSI min for CE (bullish)"
              min={45} max={70} step={1}
              value={cfg.rsi_ce_min ?? 52}
              onChange={v => update('rsi_ce_min', v)}
              hint="Only buy Calls when RSI is above this (trending up)"
            />
            <Slider
              label="RSI max for PE (bearish)"
              min={30} max={55} step={1}
              value={cfg.rsi_pe_max ?? 48}
              onChange={v => update('rsi_pe_max', v)}
              hint="Only buy Puts when RSI is below this (trending down)"
            />
          </>)}
        </div>

        {/* ── LAYER 7: VWAP Filter ─────────────────────────────────────── */}
        <SectionLabel icon="📐" title="VWAP Filter (Layer 7)" color="text-indigo-400/80" />
        <div className="bg-indigo-500/5 border border-indigo-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Enable VWAP filter"
            value={cfg.use_vwap_filter ?? true}
            onChange={v => update('use_vwap_filter', v)}
            hint="CE only when NIFTY > session VWAP; PE only when NIFTY < VWAP"
          />
          {!(cfg.use_vwap_filter ?? true) && (
            <div className="text-[8px] text-yellow-500/70">⚠ VWAP off — may enter against trend</div>
          )}
        </div>

        {/* ── LAYER 8: Tick Slope ──────────────────────────────────────── */}
        <SectionLabel icon="🔺" title="Tick Slope / Momentum (Layer 8)" color="text-pink-400/80" />
        <div className="bg-pink-500/5 border border-pink-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Enable tick slope filter"
            value={cfg.use_tick_slope ?? true}
            onChange={v => update('use_tick_slope', v)}
            hint="Last N ticks must be strictly ascending (CE) or descending (PE)"
          />
          {(cfg.use_tick_slope ?? true) && (
            <Slider
              label="Consecutive ticks required"
              min={2} max={6} step={1}
              value={cfg.tick_slope_bars ?? 3}
              onChange={v => update('tick_slope_bars', v)}
              unit=" ticks"
              hint="Higher = stricter momentum confirmation; lower = faster entries"
            />
          )}
        </div>

        {/* ── Power Hours ──────────────────────────────────────────────── */}
        <SectionLabel icon="⏰" title="Power Hours Filter" color="text-yellow-400/80" />
        <div className="bg-yellow-500/5 border border-yellow-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Restrict to power hours only"
            value={cfg.use_power_hours ?? true}
            onChange={v => update('use_power_hours', v)}
            hint="Only trade during morning (9:20–10:45) and afternoon (13:45–14:30) windows"
          />
          {(cfg.use_power_hours ?? true) && (
            <div className="grid grid-cols-2 gap-2 text-[8px] text-slate-400 mt-1">
              <div className="px-2 py-1 rounded bg-slate-800/50 border border-slate-700/50">
                <div className="font-bold text-yellow-400">Morning</div>
                <div>9:20 → {cfg.morning_end_hour ?? 10}:{String(cfg.morning_end_min ?? 45).padStart(2,'0')}</div>
              </div>
              <div className="px-2 py-1 rounded bg-slate-800/50 border border-slate-700/50">
                <div className="font-bold text-yellow-400">Afternoon</div>
                <div>{cfg.afternoon_start_hour ?? 13}:{String(cfg.afternoon_start_min ?? 45).padStart(2,'0')} → 14:30</div>
              </div>
            </div>
          )}
        </div>

        {/* ── EXIT: Partial Booking ─────────────────────────────────────── */}
        <SectionLabel icon="🏦" title="Partial Profit Booking" color="text-emerald-400/80" />
        <div className="bg-emerald-500/5 border border-emerald-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Enable partial booking (50%)"
            value={cfg.use_partial_booking ?? true}
            onChange={v => update('use_partial_booking', v)}
            hint="At trigger%, close 50% of position to lock in guaranteed profit"
          />
          {(cfg.use_partial_booking ?? true) && (
            <Slider
              label="Book 50% at gain of"
              min={10} max={50} step={5}
              value={cfg.partial_tp_pct ?? 25}
              onChange={v => update('partial_tp_pct', v)}
              unit="%" hint="Remaining 50% is held with trailing SL to let winners run"
            />
          )}
        </div>

        {/* ── EXIT: Profit / SL / Trailing ─────────────────────────────── */}
        <SectionLabel icon="💰" title="Profit Target & Stop Loss" color="text-green-400/80" />
        <div className="bg-green-500/5 border border-green-500/15 rounded-lg p-2 space-y-2">
          <Slider
            label="Profit Target"
            min={10} max={100} step={5}
            value={cfg.profit_target_pct ?? 18}
            onChange={v => update('profit_target_pct', v)}
            unit="%" hint="Exit 100% of remaining position at this gain (20% for volume strategy)"
          />
          <Slider
            label="Stop Loss"
            min={5} max={50} step={5}
            value={cfg.stop_loss_pct ?? 10}
            onChange={v => update('stop_loss_pct', v)}
            unit="%" hint="Exit when option premium loses this much (10% for volume strategy)"
          />
        </div>

        <SectionLabel icon="🔒" title="Trailing Stop-Loss" color="text-orange-400/80" />
        <div className="bg-orange-500/5 border border-orange-500/15 rounded-lg p-2 space-y-2">
          <div className="text-[8px] text-slate-500">
            Once in profit by the trigger %, a trailing SL activates. It sits N% below the peak premium — so profits are locked in as the option rises.
          </div>
          <Slider
            label="Activate trailing SL after"
            min={10} max={60} step={5}
            value={cfg.trail_trigger_pct ?? 8}
            onChange={v => update('trail_trigger_pct', v)}
            unit="% gain" hint="e.g. 8% → trail activates once premium is up 8%"
          />
          <Slider
            label="Trail distance from peak"
            min={5} max={30} step={1}
            value={cfg.trail_pct ?? 5}
            onChange={v => update('trail_pct', v)}
            unit="%" hint="e.g. 5% → SL = peak × 0.95. Wider trail lets volume-driven moves play out."
          />
        </div>

        {/* ── Max Hold Time (Theta Protection) ───────────────────────────── */}
        <SectionLabel icon="⏰" title="Max Hold Time (Theta Protection)" color="text-cyan-400/80" />
        <div className="bg-cyan-500/5 border border-cyan-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Force-exit after max hold time"
            value={cfg.use_max_hold_time ?? true}
            onChange={v => update('use_max_hold_time', v)}
            hint="Auto-close positions held too long to prevent theta/gamma decay"
          />
          {(cfg.use_max_hold_time ?? true) && (<>
            <Slider
              label="Max hold time (losing trade)"
              min={5} max={60} step={5}
              value={Math.round((cfg.max_hold_seconds ?? 1200) / 60)}
              onChange={v => update('max_hold_seconds', v * 60)}
              unit=" min" hint="Force-exit losing trades after this time. 30 min default."
            />
            <div className="text-[8px] text-emerald-400/70 bg-emerald-500/5 border border-emerald-500/15 rounded px-2 py-1">
              When trade is in profit, hold time auto-extends to 60 min to let winners run.
            </div>
          </>)}
        </div>

        {/* ── Re-entry after SL ─────────────────────────────────────────── */}
        <SectionLabel icon="🔁" title="Smart Re-entry After Stop-Loss" color="text-violet-400/80" />
        <div className="bg-violet-500/5 border border-violet-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Allow re-entry after SL hit"
            value={cfg.use_reentry ?? true}
            onChange={v => update('use_reentry', v)}
            hint="If signal is still active after cooldown, re-enter at 50% lot size"
          />
          {(cfg.use_reentry ?? true) && (<>
            <Slider
              label="Cooldown before re-entry"
              min={15} max={300} step={15}
              value={cfg.reentry_cooldown_seconds ?? 45}
              onChange={v => update('reentry_cooldown_seconds', v)}
              unit=" s" hint="Wait this many seconds after SL before checking re-entry"
            />
            <Slider
              label="Re-entry position size"
              min={25} max={100} step={25}
              value={cfg.reentry_qty_pct ?? 50}
              onChange={v => update('reentry_qty_pct', v)}
              unit="%" hint="% of full lot size. 50% = half lot for reduced risk on 2nd attempt"
            />
          </>)}
        </div>

        {/* ── LAYER 5: Risk Controls ────────────────────────────────────── */}
        <SectionLabel icon="🛡" title="Risk Controls" color="text-red-400/80" />
        <div className="bg-red-500/5 border border-red-500/15 rounded-lg p-2 space-y-2">
          <Toggle
            label="Time filter (9:20 – 15:00 IST)"
            value={cfg.use_time_filter ?? true}
            onChange={v => update('use_time_filter', v)}
            hint="No new entries before 9:20 or after 15:00. Force-exits at cutoff."
          />
          <Slider
            label="Cooldown after exit"
            min={0} max={30} step={1}
            value={Math.round((cfg.cooldown_seconds ?? 60) / 60)}
            onChange={v => update('cooldown_seconds', v * 60)}
            unit=" min" hint="Wait this long before re-entering the same direction (1 min for volume strategy)"
          />
          <Slider
            label="Max trades per direction/day"
            min={0} max={10} step={1}
            value={cfg.max_trades_per_day ?? 0}
            onChange={v => update('max_trades_per_day', v)}
            unit={cfg.max_trades_per_day === 0 ? ' (Unlimited)' : ' trades'}
            hint="0 = Unlimited. CE and PE each get this many attempts per day."
          />
        </div>

        {/* ── Enable Toggles ────────────────────────────────────────────── */}
        <SectionLabel icon="🔧" title="Enable / Disable" color="text-slate-400" />
        <div className="grid grid-cols-2 gap-2">
          <Toggle label="Trade CE (Calls)" value={cfg.enable_ce ?? true}  onChange={v => update('enable_ce', v)} />
          <Toggle label="Trade PE (Puts)"  value={cfg.enable_pe ?? true}  onChange={v => update('enable_pe', v)} />
        </div>

      </div>

      {/* ── Save / Reset ─────────────────────────────────────────────────── */}
      {dirty && (
        <div className="flex gap-2 mt-3">
          <button
            onClick={handleSave}
            className="flex-1 py-1.5 rounded-lg text-[10px] font-bold bg-blue-500/15 text-blue-400
                       border border-blue-500/40 hover:bg-blue-500/25 transition-colors"
          >
            {saved ? '✓ Saved!' : 'Save Config'}
          </button>
          <button
            onClick={() => setLocal(null)}
            className="px-3 py-1.5 rounded-lg text-[10px] font-bold bg-slate-700/30 text-slate-400
                       border border-border hover:border-slate-500 transition-colors"
          >
            Reset
          </button>
        </div>
      )}

    </div>
  )
}
