import { useState, useEffect, useRef } from 'react'
import { useAlgoStore } from '../store/algoStore'

const MODELS = [
  { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5', desc: 'Fastest & cheapest — quick scans', cost: '~₹0.08/call' },
  { id: 'claude-sonnet-4-5-20250929', name: 'Claude Sonnet 4.5', desc: 'Great balance of speed & intelligence', cost: '~₹0.25/call' },
  { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', desc: 'Latest — best speed + quality', cost: '~₹0.25/call' },
  { id: 'claude-opus-4-6', name: 'Claude Opus 4.6', desc: 'Most powerful — deepest analysis', cost: '~₹0.40/call' },
]

// ─── API Key Setup Screen ────────────────────────────────────────────────────
function APIKeySetup() {
  const [apiKey, setApiKey] = useState('')
  const [selectedModel, setSelectedModel] = useState(MODELS[0].id)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const { send, aiStatus, wsConnected, setAiStatus } = useAlgoStore()

  // Clear loading when we get any ai_status response (connected or not)
  useEffect(() => {
    if (loading && aiStatus.message) {
      setLoading(false)
      if (!aiStatus.connected && aiStatus.message) {
        setError(aiStatus.message)
      }
    }
    if (loading && aiStatus.connected) {
      setLoading(false)
    }
  }, [aiStatus, loading])

  const handleConnect = async () => {
    if (!apiKey.trim()) return
    setError('')
    setLoading(true)
    try {
      // Use REST API instead of WebSocket — more reliable for one-shot actions
      const res = await fetch('/api/ai/set-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: apiKey.trim(), model: selectedModel }),
      })
      const data = await res.json()
      console.log('[AITips] set-key response:', data)
      if (data.connected) {
        // Directly update store so UI transitions immediately
        setAiStatus({
          connected: true,
          model: data.model || selectedModel,
          has_key: true,
          is_calling: false,
          message: data.message || '',
        })
        setLoading(false)
      } else {
        setError(data.message || 'Connection failed')
        setLoading(false)
      }
    } catch (e) {
      console.error('[AITips] set-key fetch failed:', e)
      setError(`Failed to connect: ${e.message}`)
      setLoading(false)
    }
  }

  return (
    <div className="max-w-xl mx-auto py-8">
      <div className="bg-card border border-border rounded-2xl p-6 space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="text-3xl">🤖</div>
          <h2 className="text-lg font-bold text-white">Claude AI Market Analyst</h2>
          <p className="text-[11px] text-slate-400 max-w-md mx-auto leading-relaxed">
            Connect your Anthropic API key to get AI-powered stock & option recommendations
            based on live market data from your algo engine.
          </p>
        </div>

        {/* API Key Input */}
        <div className="space-y-2">
          <label className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
            Claude API Key
          </label>
          <div className="relative">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleConnect()}
              placeholder="sk-ant-api03-..."
              className="w-full bg-slate-800/60 border border-border rounded-xl px-4 py-3 text-[12px] text-white placeholder-slate-600 focus:outline-none focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/20 font-mono"
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2">
              <span className="text-[8px] text-slate-600 bg-slate-800 px-1.5 py-0.5 rounded">
                {apiKey ? '••••' : 'required'}
              </span>
            </div>
          </div>
          <p className="text-[9px] text-slate-600">
            Get your API key from{' '}
            <span className="text-blue-400">console.anthropic.com</span>
            {' '}→ API Keys
          </p>
        </div>

        {/* Model Selection */}
        <div className="space-y-2">
          <label className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
            Select Model
          </label>
          <div className="space-y-2">
            {MODELS.map(m => (
              <button key={m.id} onClick={() => setSelectedModel(m.id)}
                className={`w-full text-left px-4 py-3 rounded-xl border transition-all ${
                  selectedModel === m.id
                    ? 'bg-blue-500/10 border-blue-500/40 ring-1 ring-blue-500/20'
                    : 'bg-slate-800/30 border-border hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-semibold text-white">{m.name}</div>
                    <div className="text-[9px] text-slate-400 mt-0.5">{m.desc}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[8px] text-slate-500 bg-slate-800 px-1.5 py-0.5 rounded font-mono">
                      {m.cost}
                    </span>
                    <div className={`w-3 h-3 rounded-full border-2 ${
                      selectedModel === m.id
                        ? 'border-blue-400 bg-blue-400'
                        : 'border-slate-600'
                    }`} />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Error Message */}
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-2.5 text-[10px] text-red-400">
            {error}
          </div>
        )}

        {/* Connect Button */}
        <button
          onClick={handleConnect}
          disabled={!apiKey.trim() || loading}
          className={`w-full py-3 rounded-xl text-[12px] font-bold uppercase tracking-wider transition-all ${
            apiKey.trim() && !loading
              ? 'bg-blue-500 hover:bg-blue-600 text-white shadow-lg shadow-blue-500/20'
              : 'bg-slate-800 text-slate-600 cursor-not-allowed'
          }`}
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              Connecting...
            </span>
          ) : 'Connect Claude AI'}
        </button>

        {/* Info */}
        <div className="bg-slate-800/30 rounded-xl p-3 space-y-2">
          <div className="text-[9px] font-semibold text-slate-400">How it works:</div>
          <div className="text-[9px] text-slate-500 space-y-1">
            <p>1. Your live market data (NIFTY, VIX, stock prices, RSI, breadth) is packaged into a prompt</p>
            <p>2. Claude analyses the data and generates stock picks, option tips & market outlook</p>
            <p>3. New analysis runs on-demand (click "Analyse Now") — throttled to every 2 minutes</p>
            <p>4. Typical cost: ₹2-5 per analysis depending on the model chosen</p>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Confidence Bar ──────────────────────────────────────────────────────────
function ConfidenceBar({ value, max = 10 }) {
  const pct = (value / max) * 100
  const color = pct >= 70 ? 'bg-green-500' : pct >= 40 ? 'bg-yellow-500' : 'bg-red-500'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-slate-700 rounded-full overflow-hidden">
        <div className={`h-full ${color} rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[9px] font-mono text-slate-400">{value}/{max}</span>
    </div>
  )
}

// ─── Market Outlook Card ─────────────────────────────────────────────────────
function OutlookCard({ data }) {
  const outlook = data.market_outlook || 'NEUTRAL'
  const colors = {
    BULLISH: { bg: 'bg-green-500/10', border: 'border-green-500/30', text: 'text-green-400', icon: '📈' },
    BEARISH: { bg: 'bg-red-500/10', border: 'border-red-500/30', text: 'text-red-400', icon: '📉' },
    NEUTRAL: { bg: 'bg-yellow-500/10', border: 'border-yellow-500/30', text: 'text-yellow-300', icon: '📊' },
    SIDEWAYS: { bg: 'bg-blue-500/10', border: 'border-blue-500/30', text: 'text-blue-400', icon: '↔️' },
  }
  const c = colors[outlook] || colors.NEUTRAL

  return (
    <div className={`${c.bg} border ${c.border} rounded-xl p-4`}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xl">{c.icon}</span>
          <div>
            <div className={`text-[14px] font-black ${c.text}`}>{outlook}</div>
            <div className="text-[8px] text-slate-500">Market Outlook</div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[8px] text-slate-500 mb-0.5">Confidence</div>
          <ConfidenceBar value={data.confidence || 5} />
        </div>
      </div>
      {data.market_summary && (
        <p className="text-[10px] text-slate-300 leading-relaxed">{data.market_summary}</p>
      )}
    </div>
  )
}

// ─── NIFTY View Card ─────────────────────────────────────────────────────────
function NiftyViewCard({ data }) {
  const nv = data.nifty_view
  if (!nv) return null
  const bias = nv.bias || 'NEUTRAL'
  const color = bias === 'BULLISH' ? 'text-green-400' : bias === 'BEARISH' ? 'text-red-400' : 'text-yellow-300'

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-blue-500 before:rounded">
        NIFTY Analysis
      </div>
      <div className="grid grid-cols-3 gap-3 mb-3">
        <div className="bg-slate-800/40 rounded-lg p-2 text-center">
          <div className="text-[7px] text-slate-500 uppercase">Bias</div>
          <div className={`text-[12px] font-black ${color}`}>{bias}</div>
        </div>
        <div className="bg-green-500/5 rounded-lg p-2 text-center border border-green-500/10">
          <div className="text-[7px] text-slate-500 uppercase">Support</div>
          <div className="text-[12px] font-black font-mono text-green-400">
            {nv.support?.toLocaleString('en-IN') || '—'}
          </div>
        </div>
        <div className="bg-red-500/5 rounded-lg p-2 text-center border border-red-500/10">
          <div className="text-[7px] text-slate-500 uppercase">Resistance</div>
          <div className="text-[12px] font-black font-mono text-red-400">
            {nv.resistance?.toLocaleString('en-IN') || '—'}
          </div>
        </div>
      </div>
      {nv.analysis && (
        <p className="text-[10px] text-slate-400 leading-relaxed">{nv.analysis}</p>
      )}
    </div>
  )
}

// ─── Stock Picks Table (with LIVE LTP) ──────────────────────────────────────
function StockPicksCard({ picks }) {
  if (!picks || picks.length === 0) return null
  const { market } = useAlgoStore()
  const stocks = market?.stocks || {}

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-amber-500 before:rounded">
        AI Stock Picks
      </div>
      <div className="space-y-2">
        {picks.map((pick, i) => {
          const isBuy = pick.action === 'BUY'
          // Live price from market data, fallback to AI-provided LTP
          const liveLtp = stocks[pick.sym]?.ltp || pick.ltp || 0
          const entryLtp = pick.ltp || liveLtp
          // P&L since recommendation
          const pnlPct = entryLtp > 0 ? ((liveLtp - entryLtp) / entryLtp * 100) : 0
          const pnlDir = isBuy ? pnlPct : -pnlPct // For SELL, profit when price drops
          // Distance to target and SL
          const distTarget = pick.target && liveLtp ? ((pick.target - liveLtp) / liveLtp * 100) : null
          const distSL = pick.stop_loss && liveLtp ? ((pick.stop_loss - liveLtp) / liveLtp * 100) : null
          // Hit detection
          const targetHit = isBuy ? (liveLtp >= pick.target) : (liveLtp <= pick.target)
          const slHit = isBuy ? (liveLtp <= pick.stop_loss) : (liveLtp >= pick.stop_loss)

          return (
            <div key={i} className={`rounded-xl border p-3 ${
              targetHit ? 'bg-green-500/10 border-green-500/30' :
              slHit ? 'bg-red-500/10 border-red-500/30' :
              isBuy ? 'bg-green-500/5 border-green-500/15' : 'bg-red-500/5 border-red-500/15'
            }`}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className={`text-[8px] font-black px-2 py-0.5 rounded border ${
                    isBuy ? 'bg-green-500/20 text-green-400 border-green-500/30'
                           : 'bg-red-500/20 text-red-400 border-red-500/30'
                  }`}>{pick.action}</span>
                  <span className="text-[12px] font-bold text-white">{pick.sym}</span>
                  {pick.holding && (
                    <span className="text-[7px] bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded px-1.5 py-0.5">
                      {pick.holding}
                    </span>
                  )}
                  {targetHit && <span className="text-[7px] bg-green-500/20 text-green-400 border border-green-500/30 rounded px-1.5 py-0.5 font-bold animate-pulse">TARGET HIT ✓</span>}
                  {slHit && <span className="text-[7px] bg-red-500/20 text-red-400 border border-red-500/30 rounded px-1.5 py-0.5 font-bold">SL HIT ✗</span>}
                </div>
                {pick.confidence && <ConfidenceBar value={pick.confidence} />}
              </div>
              <div className="grid grid-cols-5 gap-2 mb-2 text-[9px]">
                <div>
                  <div className="text-slate-500 text-[7px]">LIVE LTP</div>
                  <div className="font-mono text-white font-bold text-[11px]">
                    ₹{liveLtp?.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </div>
                  <div className={`text-[8px] font-mono font-semibold ${pnlDir >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                    {pnlDir >= 0 ? '▲' : '▼'} {Math.abs(pnlPct).toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 text-[7px]">ENTRY</div>
                  <div className="font-mono text-slate-300 font-semibold">
                    ₹{entryLtp?.toLocaleString('en-IN')}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 text-[7px]">TARGET</div>
                  <div className={`font-mono font-semibold ${isBuy ? 'text-green-400' : 'text-red-400'}`}>
                    ₹{pick.target?.toLocaleString('en-IN')}
                  </div>
                  {distTarget != null && (
                    <div className="text-[7px] text-slate-500 font-mono">{distTarget > 0 ? '+' : ''}{distTarget.toFixed(1)}% away</div>
                  )}
                </div>
                <div>
                  <div className="text-slate-500 text-[7px]">STOP LOSS</div>
                  <div className="font-mono text-amber-400 font-semibold">
                    ₹{pick.stop_loss?.toLocaleString('en-IN')}
                  </div>
                  {distSL != null && (
                    <div className="text-[7px] text-slate-500 font-mono">{distSL > 0 ? '+' : ''}{distSL.toFixed(1)}% away</div>
                  )}
                </div>
                <div>
                  <div className="text-slate-500 text-[7px]">P&L</div>
                  <div className={`font-mono font-bold text-[11px] ${pnlDir >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                    {pnlDir >= 0 ? '+' : ''}{pnlDir.toFixed(2)}%
                  </div>
                </div>
              </div>
              {pick.reason && (
                <div className="text-[9px] text-slate-400 bg-slate-800/40 rounded-lg px-2.5 py-1.5">
                  💡 {pick.reason}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Option Tips Card (with full pricing) ───────────────────────────────────
function OptionTipsCard({ tips }) {
  if (!tips || tips.length === 0) return null

  const riskColor = { LOW: 'text-green-400', MEDIUM: 'text-yellow-300', HIGH: 'text-red-400' }
  const riskBg = { LOW: 'bg-green-500/10', MEDIUM: 'bg-yellow-500/10', HIGH: 'bg-red-500/10' }

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-purple-500 before:rounded">
        AI Option Strategies
      </div>
      <div className="space-y-2">
        {tips.map((tip, i) => (
          <div key={i} className="bg-purple-500/5 border border-purple-500/15 rounded-xl p-3">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className={`text-[8px] font-black px-2 py-0.5 rounded border ${
                  tip.action === 'BUY'
                    ? 'bg-green-500/20 text-green-400 border-green-500/30'
                    : 'bg-red-500/20 text-red-400 border-red-500/30'
                }`}>{tip.action}</span>
                <span className="text-[11px] font-bold text-white">{tip.strategy}</span>
              </div>
              <span className={`text-[8px] font-bold px-2 py-0.5 rounded ${riskBg[tip.risk] || ''} ${riskColor[tip.risk] || 'text-slate-400'}`}>
                {tip.risk} RISK
              </span>
            </div>

            {/* Option Details Grid */}
            <div className="grid grid-cols-6 gap-2 mb-2 bg-slate-800/40 rounded-lg p-2">
              {tip.instrument && (
                <div>
                  <div className="text-[7px] text-slate-500">INSTRUMENT</div>
                  <div className="text-[9px] font-mono text-white font-semibold">{tip.instrument}</div>
                </div>
              )}
              {tip.strike && (
                <div>
                  <div className="text-[7px] text-slate-500">STRIKE</div>
                  <div className="text-[9px] font-mono text-white font-bold">₹{tip.strike?.toLocaleString('en-IN')}</div>
                </div>
              )}
              {tip.option_type && (
                <div>
                  <div className="text-[7px] text-slate-500">TYPE</div>
                  <div className={`text-[9px] font-mono font-bold ${tip.option_type === 'CE' ? 'text-green-400' : 'text-red-400'}`}>
                    {tip.option_type}
                  </div>
                </div>
              )}
              {tip.entry_price && (
                <div>
                  <div className="text-[7px] text-slate-500">ENTRY PREMIUM</div>
                  <div className="text-[9px] font-mono text-blue-400 font-bold">₹{tip.entry_price?.toLocaleString('en-IN')}</div>
                </div>
              )}
              {tip.target_price && (
                <div>
                  <div className="text-[7px] text-slate-500">TARGET</div>
                  <div className="text-[9px] font-mono text-green-400 font-bold">₹{tip.target_price?.toLocaleString('en-IN')}</div>
                </div>
              )}
              {tip.stop_loss_price && (
                <div>
                  <div className="text-[7px] text-slate-500">STOP LOSS</div>
                  <div className="text-[9px] font-mono text-red-400 font-bold">₹{tip.stop_loss_price?.toLocaleString('en-IN')}</div>
                </div>
              )}
            </div>

            {/* Percentage targets row */}
            <div className="flex items-center gap-4 mb-2 text-[9px]">
              {tip.expiry && (
                <div>
                  <span className="text-slate-500">Expiry: </span>
                  <span className="text-blue-400 font-semibold">{tip.expiry}</span>
                </div>
              )}
              {tip.target_pct != null && (
                <div>
                  <span className="text-slate-500">Target: </span>
                  <span className="text-green-400 font-mono font-semibold">+{tip.target_pct}%</span>
                </div>
              )}
              {tip.stop_loss_pct != null && (
                <div>
                  <span className="text-slate-500">Stop Loss: </span>
                  <span className="text-red-400 font-mono font-semibold">-{tip.stop_loss_pct}%</span>
                </div>
              )}
              {tip.entry_price && tip.target_price && tip.stop_loss_price && (
                <div>
                  <span className="text-slate-500">R:R </span>
                  <span className="text-blue-400 font-mono font-semibold">
                    1:{((tip.target_price - tip.entry_price) / (tip.entry_price - tip.stop_loss_price)).toFixed(1)}
                  </span>
                </div>
              )}
            </div>

            {tip.reasoning && (
              <div className="text-[9px] text-slate-400 bg-slate-800/40 rounded-lg px-2.5 py-1.5">
                {tip.reasoning}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── AI Trade History ───────────────────────────────────────────────────────
function AITradeHistory({ allAnalyses }) {
  if (!allAnalyses || allAnalyses.length === 0) return null
  const { market } = useAlgoStore()
  const stocks = market?.stocks || {}

  // Flatten all stock picks across analyses with timestamps
  const allPicks = []
  allAnalyses.forEach(analysis => {
    const ts = analysis._timestamp
    const model = analysis._model
    if (analysis.stock_picks) {
      analysis.stock_picks.forEach(pick => {
        allPicks.push({ ...pick, _ts: ts, _model: model })
      })
    }
  })

  if (allPicks.length === 0) return null

  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-teal-500 before:rounded">
        Today's AI Trade History ({allPicks.length} picks)
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[8px] font-mono">
          <thead>
            <tr className="text-slate-500 border-b border-border">
              <th className="text-left px-2 py-1.5">Time</th>
              <th className="text-left px-2 py-1.5">Stock</th>
              <th className="text-center px-2 py-1.5">Signal</th>
              <th className="text-right px-2 py-1.5">Entry</th>
              <th className="text-right px-2 py-1.5">Live CMP</th>
              <th className="text-right px-2 py-1.5">Target</th>
              <th className="text-right px-2 py-1.5">SL</th>
              <th className="text-right px-2 py-1.5">P&L</th>
              <th className="text-center px-2 py-1.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {allPicks.map((pick, i) => {
              const isBuy = pick.action === 'BUY'
              const liveLtp = stocks[pick.sym]?.ltp || pick.ltp || 0
              const entryLtp = pick.ltp || 0
              const pnlPct = entryLtp > 0 ? ((liveLtp - entryLtp) / entryLtp * 100) : 0
              const pnlDir = isBuy ? pnlPct : -pnlPct
              const targetHit = isBuy ? (liveLtp >= pick.target) : (liveLtp <= pick.target)
              const slHit = isBuy ? (liveLtp <= pick.stop_loss) : (liveLtp >= pick.stop_loss)
              const status = targetHit ? 'TARGET' : slHit ? 'SL HIT' : 'OPEN'
              const statusColor = targetHit ? 'text-green-400 bg-green-500/10' : slHit ? 'text-red-400 bg-red-500/10' : 'text-blue-400 bg-blue-500/10'
              const time = pick._ts ? new Date(pick._ts * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'

              return (
                <tr key={i} className="hover:bg-slate-800/30">
                  <td className="px-2 py-1.5 text-slate-400">{time}</td>
                  <td className="px-2 py-1.5 text-white font-semibold">{pick.sym}</td>
                  <td className={`text-center px-2 py-1.5 font-bold ${isBuy ? 'text-green-400' : 'text-red-400'}`}>
                    {pick.action}
                  </td>
                  <td className="text-right px-2 py-1.5 text-slate-300">₹{entryLtp?.toLocaleString('en-IN')}</td>
                  <td className="text-right px-2 py-1.5 text-white font-semibold">₹{liveLtp?.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                  <td className="text-right px-2 py-1.5 text-green-400">₹{pick.target?.toLocaleString('en-IN')}</td>
                  <td className="text-right px-2 py-1.5 text-amber-400">₹{pick.stop_loss?.toLocaleString('en-IN')}</td>
                  <td className={`text-right px-2 py-1.5 font-bold ${pnlDir >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                    {pnlDir >= 0 ? '+' : ''}{pnlDir.toFixed(2)}%
                  </td>
                  <td className="text-center px-2 py-1.5">
                    <span className={`text-[7px] font-bold px-1.5 py-0.5 rounded ${statusColor}`}>{status}</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Analysis Cards (Sector, VIX, Risk) ──────────────────────────────────────
function InsightCard({ title, content, icon, accentColor = 'blue' }) {
  if (!content) return null
  const colors = {
    blue: 'bg-blue-500', amber: 'bg-amber-500', red: 'bg-red-500',
    purple: 'bg-purple-500', teal: 'bg-teal-500',
  }
  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="text-[10px] uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:rounded" style={{
        '--tw-content': "''",
      }}>
        <span className={`w-0.5 h-3 ${colors[accentColor] || colors.blue} rounded -ml-[calc(0.125rem+1.5px)]`} />
        {icon} {title}
      </div>
      <p className="text-[10px] text-slate-300 leading-relaxed">{content}</p>
    </div>
  )
}

// ─── Debounce tips to prevent table flickering ──────────────────────────────
function useStableTips(tips, delay = 3000) {
  const [stable, setStable] = useState(tips)
  const timer = useRef(null)
  useEffect(() => {
    if (!stable?.intraday_signals?.length && tips?.intraday_signals?.length) {
      setStable(tips)
      return
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setStable(tips), delay)
    return () => clearTimeout(timer.current)
  }, [tips, delay])
  return stable
}

// ─── Intraday Quick Tips (Rule-Based) ────────────────────────────────────────
function IntradayQuickTips({ tips: liveTips }) {
  const tips = useStableTips(liveTips, 3000)
  if (!tips || !tips.intraday_signals || tips.intraday_signals.length === 0) {
    return null
  }

  const signals = tips.intraday_signals || []

  // Separate BUY and SELL signals — stable sort by sym
  const stableSort = (arr) => [...arr].sort((a, b) => b.score - a.score || a.sym.localeCompare(b.sym))
  const buySignals = stableSort(signals.filter(s => s.action === 'BUY'))
  const sellSignals = stableSort(signals.filter(s => s.action === 'SELL'))
  const allSignals = [...buySignals, ...sellSignals]

  // Count summary
  const topMovers = tips.top_movers || {}
  const buyCount = buySignals.length
  const sellCount = sellSignals.length
  const marketScore = topMovers.avg_score ? topMovers.avg_score.toFixed(1) : '0'

  return (
    <div className="bg-card border border-border rounded-xl p-4 space-y-3">
      {/* Header */}
      <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-cyan-500 before:rounded">
        Intraday Quick Tips
      </div>

      {/* Summary Bar */}
      {(buyCount > 0 || sellCount > 0) && (
        <div className="bg-slate-800/40 border border-border rounded-lg p-3 flex items-center justify-center gap-6">
          <div className="flex items-center gap-2">
            <div className="text-xs font-bold text-green-400">{buyCount}</div>
            <div className="text-[9px] text-slate-400">Buy Signals</div>
          </div>
          <div className="w-px h-4 bg-slate-700" />
          <div className="flex items-center gap-2">
            <div className="text-xs font-bold text-red-400">{sellCount}</div>
            <div className="text-[9px] text-slate-400">Sell Signals</div>
          </div>
          <div className="w-px h-4 bg-slate-700" />
          <div className="flex items-center gap-2">
            <div className="text-xs font-bold text-blue-400">{marketScore}</div>
            <div className="text-[9px] text-slate-400">Market Score</div>
          </div>
        </div>
      )}

      {/* Signals Table */}
      {allSignals.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[8px] font-mono">
            <thead>
              <tr className="text-slate-500 border-b border-border">
                <th className="text-left px-2 py-1.5 font-semibold">Stock</th>
                <th className="text-center px-2 py-1.5 font-semibold">Signal</th>
                <th className="text-right px-2 py-1.5 font-semibold">CMP</th>
                <th className="text-right px-2 py-1.5 font-semibold">Entry Range</th>
                <th className="text-right px-2 py-1.5 font-semibold">Target</th>
                <th className="text-right px-2 py-1.5 font-semibold">SL</th>
                <th className="text-right px-2 py-1.5 font-semibold">R:R</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {allSignals.map((signal, i) => {
                const isBuy = signal.action === 'BUY'
                const bgColor = isBuy ? 'bg-green-500/5' : 'bg-red-500/5'
                const signalColor = isBuy ? 'text-green-400' : 'text-red-400'
                const entryRange = signal.entry_low && signal.entry_high
                  ? `${signal.entry_low.toFixed(2)}–${signal.entry_high.toFixed(2)}`
                  : signal.ltp?.toFixed(2) || '—'
                const targetPct = signal.target_pct ? `+${signal.target_pct.toFixed(1)}%` : '—'
                const slPct = signal.sl_pct ? `−${signal.sl_pct.toFixed(1)}%` : '—'
                const rr = signal.rr_ratio ? signal.rr_ratio.toFixed(2) : '—'

                return (
                  <tr key={i} className={`${bgColor} hover:bg-opacity-75 transition-colors`}>
                    <td className="px-2 py-1.5">
                      <div className="font-semibold text-white">{signal.sym}</div>
                      <div className="text-slate-500">{signal.name}</div>
                    </td>
                    <td className={`text-center px-2 py-1.5 font-bold ${signalColor}`}>
                      {signal.action}
                    </td>
                    <td className="text-right px-2 py-1.5 text-white font-semibold">
                      {signal.ltp?.toLocaleString('en-IN')}
                    </td>
                    <td className="text-right px-2 py-1.5 text-slate-300">
                      {entryRange}
                    </td>
                    <td className="text-right px-2 py-1.5">
                      <span className="text-green-400 font-semibold">{targetPct}</span>
                    </td>
                    <td className="text-right px-2 py-1.5">
                      <span className="text-red-400 font-semibold">{slPct}</span>
                    </td>
                    <td className="text-right px-2 py-1.5 text-blue-400 font-semibold">
                      {rr}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Info text */}
      <div className="text-[8px] text-slate-500 bg-slate-800/20 rounded px-2.5 py-1.5">
        Data from rule-based analysis engine • Real-time via WebSocket • Refresh for latest signals
      </div>
    </div>
  )
}

// ─── Connected Dashboard ─────────────────────────────────────────────────────
function AIAnalysisDashboard() {
  const { aiTips, aiStatus, send, market, tips, setAiTips, setAiStatus } = useAlgoStore()
  const [analysing, setAnalysing] = useState(false)
  const [analyseError, setAnalyseError] = useState('')
  const [analysisHistory, setAnalysisHistory] = useState([])
  const historyRef = useRef([])

  // Track all analyses in history
  useEffect(() => {
    if (aiTips && aiTips._timestamp && !aiTips._cached && !aiTips.error) {
      const isDuplicate = historyRef.current.some(h => h._timestamp === aiTips._timestamp)
      if (!isDuplicate) {
        historyRef.current = [...historyRef.current, aiTips]
        setAnalysisHistory([...historyRef.current])
      }
    }
  }, [aiTips])

  const data = aiTips || {}
  const hasData = data && !data.error && (data.market_summary || data.stock_picks)
  const hasRuleBasedTips = tips && tips.intraday_signals && tips.intraday_signals.length > 0

  const handleAnalyse = async (force) => {
    // Guard against React event being passed as argument from onClick
    if (force && typeof force !== 'boolean') force = false
    setAnalysing(true)
    setAnalyseError('')
    try {
      const res = await fetch('/api/ai/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force }),
      })
      const result = await res.json()
      console.log('[AITips] analyse response:', result)
      if (result.error) {
        setAnalyseError(result.error)
        console.warn('[AITips] analyse error:', result.error)
      } else if (result.data) {
        // Directly update store with AI analysis data
        setAiTips(result.data)
        setAiStatus({
          connected: true,
          model: aiStatus.model || 'claude-sonnet-4-6',
          has_key: true,
          is_calling: false,
          message: 'Analysis complete',
        })
      }
    } catch (e) {
      console.error('[AITips] analyse fetch failed:', e)
      setAnalyseError(`Network error: ${e.message}`)
    } finally {
      setAnalysing(false)
    }
  }

  const handleForceAnalyse = () => handleAnalyse(true)

  const handleDisconnect = async () => {
    try {
      await fetch('/api/ai/disconnect', { method: 'POST' })
    } catch (e) {
      console.error('[AITips] disconnect failed:', e)
    }
  }

  const handleModelChange = async (model) => {
    try {
      await fetch('/api/ai/set-model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
      })
    } catch (e) {
      console.error('[AITips] set-model failed:', e)
    }
  }

  // Clear analysing when we get data back
  useEffect(() => {
    if (aiTips && !aiTips._cached) {
      setAnalysing(false)
    }
  }, [aiTips])

  return (
    <div className="space-y-3">
      {/* Top Bar: Status + Actions */}
      <div className="bg-card border border-border rounded-xl p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
              <span className="text-[10px] font-semibold text-green-400">Claude AI Connected</span>
            </div>
            <span className="text-[8px] text-slate-500 bg-slate-800 px-2 py-0.5 rounded font-mono">
              {aiStatus.model || 'claude-sonnet-4-6'}
            </span>
            <div className="flex items-center gap-2 text-[9px] text-slate-500">
              <span>NIFTY ₹{market.nifty?.toLocaleString('en-IN')}</span>
              <span>VIX {market.vix?.toFixed(2)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Model Switcher */}
            <select
              value={aiStatus.model || 'claude-sonnet-4-6'}
              onChange={(e) => handleModelChange(e.target.value)}
              className="bg-slate-800 border border-border rounded-lg text-[9px] text-slate-300 px-2 py-1 focus:outline-none focus:border-blue-500/50"
            >
              {MODELS.map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>

            <button
              onClick={() => handleAnalyse(false)}
              disabled={analysing || aiStatus.is_calling}
              className={`px-4 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all ${
                analysing || aiStatus.is_calling
                  ? 'bg-slate-700 text-slate-500 cursor-not-allowed'
                  : 'bg-blue-500 hover:bg-blue-600 text-white shadow-lg shadow-blue-500/20'
              }`}
            >
              {analysing || aiStatus.is_calling ? (
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Analysing...
                </span>
              ) : '🤖 Analyse Now'}
            </button>

            <button onClick={handleDisconnect}
              className="px-2 py-1.5 rounded-lg text-[9px] text-slate-500 border border-border hover:text-red-400 hover:border-red-500/30 transition-colors"
            >
              Disconnect
            </button>
          </div>
        </div>

        {/* Cooldown / Cached info */}
        {data._cached && data._next_in && (
          <div className="mt-2 text-[9px] text-slate-500 text-center bg-slate-800/30 rounded-lg py-1">
            Showing cached analysis — next fresh analysis available in {data._next_in}s
            <button onClick={handleForceAnalyse}
              className="ml-2 text-blue-400 hover:text-blue-300 underline">
              Force refresh
            </button>
          </div>
        )}
      </div>

      {/* Error State */}
      {data.error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-center">
          <div className="text-red-400 text-[12px] font-semibold mb-1">Analysis Error</div>
          <div className="text-[10px] text-red-300/80">{data.error}</div>
          <button onClick={handleForceAnalyse}
            className="mt-2 px-4 py-1.5 bg-red-500/20 text-red-400 border border-red-500/30 rounded-lg text-[10px] font-semibold hover:bg-red-500/30 transition-colors">
            Retry
          </button>
        </div>
      )}

      {/* Intraday Tips (always show when available, even if no AI analysis yet) */}
      {hasRuleBasedTips && (
        <IntradayQuickTips tips={tips} />
      )}

      {/* Empty State (show if no rule-based tips and no AI data) */}
      {!hasData && !data.error && !analysing && !hasRuleBasedTips && (
        <div className="bg-card border border-border rounded-xl p-10 text-center space-y-3">
          <div className="text-3xl">📊</div>
          <div className="text-[12px] text-slate-400">
            Waiting for intraday signals...
          </div>
          <div className="text-[9px] text-slate-600">
            Rule-based tips will appear here when market data is received. Click <span className="text-blue-400 font-semibold">"Analyse Now"</span> to add AI-powered insights.
          </div>
        </div>
      )}

      {/* Error State */}
      {analyseError && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 space-y-2">
          <div className="text-[11px] font-semibold text-red-400">Analysis Failed</div>
          <div className="text-[10px] text-red-300/80">{analyseError}</div>
          <button
            onClick={() => { setAnalyseError(''); handleAnalyse(true); }}
            className="text-[9px] text-blue-400 hover:text-blue-300 underline"
          >
            Retry with force
          </button>
        </div>
      )}

      {/* Loading State */}
      {analysing && !hasData && (
        <div className="bg-card border border-border rounded-xl p-10 text-center space-y-3">
          <div className="w-8 h-8 border-3 border-blue-500/30 border-t-blue-500 rounded-full animate-spin mx-auto" />
          <div className="text-[12px] text-blue-400 font-semibold">Analysing Live Market Data...</div>
          <div className="text-[9px] text-slate-500">
            Claude is processing NIFTY 50 stocks, VIX, breadth, RSI, and more
          </div>
        </div>
      )}

      {/* AI Analysis Results (shown below rule-based tips) */}
      {hasData && (
        <div className="space-y-3 border-t border-border pt-3 mt-3">
          <div className="text-[10px] uppercase tracking-widest text-slate-500 flex items-center gap-1.5 before:content-[''] before:w-0.5 before:h-3 before:bg-blue-500 before:rounded">
            AI Analysis (Claude)
          </div>

          {/* Row 1: Market Outlook + NIFTY View */}
          <div className="grid grid-cols-2 gap-3">
            <OutlookCard data={data} />
            <NiftyViewCard data={data} />
          </div>

          {/* Row 2: Stock Picks */}
          <StockPicksCard picks={data.stock_picks} />

          {/* Row 3: Option Tips */}
          <OptionTipsCard tips={data.option_tips} />

          {/* Row 4: Insights Grid */}
          <div className="grid grid-cols-3 gap-3">
            <InsightCard title="Sector Analysis" content={data.sector_analysis} icon="📊" accentColor="teal" />
            <InsightCard title="VIX Analysis" content={data.vix_analysis} icon="⚡" accentColor="purple" />
            <InsightCard title="Risk Warning" content={data.risk_warning} icon="⚠️" accentColor="red" />
          </div>

          {/* Row 5: Trade History */}
          <AITradeHistory allAnalyses={analysisHistory} />

          {/* Timestamp */}
          {data._timestamp && (
            <div className="text-center text-[8px] text-slate-600">
              Analysis generated at {new Date(data._timestamp * 1000).toLocaleTimeString('en-IN')}
              {' · '}Model: {data._model || 'unknown'}
              {data._cached && ' · (cached)'}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Main AITips Component (switches between setup & dashboard) ──────────────
export default function AITips() {
  const { aiStatus } = useAlgoStore()

  if (aiStatus.connected) {
    return <AIAnalysisDashboard />
  }

  return <APIKeySetup />
}
