import { useState } from 'react'
import { useAlgoStore } from '../store/algoStore'

const API_BASE = '/api'

export default function ZerodhaModal({ onClose }) {
  const { algo } = useAlgoStore()
  const [apiKey, setApiKey] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [step, setStep] = useState(algo.broker_connected ? 'connected' : 'token')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const handleConnect = async () => {
    if (!apiKey.trim()) { setError('Please enter your Zerodha API Key'); return }
    if (!accessToken.trim()) { setError('Please paste your Zerodha Access Token'); return }
    setLoading(true)
    setError('')
    setStatus('Connecting to Zerodha live feed…')
    try {
      const res = await fetch(`${API_BASE}/auth/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: apiKey.trim(),
          access_token: accessToken.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Connection failed')
      setStatus('Connected! Live data streaming…')
      setStep('connected')
    } catch (e) {
      setError(e.message)
      setStatus('')
    } finally {
      setLoading(false)
    }
  }

  const handleDisconnect = async () => {
    setLoading(true)
    try {
      await fetch(`${API_BASE}/auth/disconnect`, { method: 'POST' })
      setStep('token')
      setApiKey('')
      setAccessToken('')
      setStatus('')
    } catch {}
    setLoading(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-panel border border-border rounded-2xl w-full max-w-md mx-4 p-5 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-teal-600 flex items-center justify-center text-lg font-black text-white">
              Z
            </div>
            <div>
              <div className="font-bold text-sm">Zerodha KiteConnect</div>
              <div className="text-[9px] text-slate-500">WebSocket — NIFTY 50 Live Feed</div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-slate-700/40 flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-700 transition-colors text-sm"
          >✕</button>
        </div>

        {step === 'connected' ? (
          <div className="space-y-3">
            <div className="bg-green-500/10 border border-green-500/30 rounded-xl p-3 text-center">
              <div className="text-2xl mb-1">✅</div>
              <div className="text-green-400 font-bold text-sm">Connected to Zerodha</div>
              <div className="text-[10px] text-slate-400 mt-0.5">Live NIFTY 50 data streaming via KiteConnect</div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10px]">
              <div className="bg-card border border-border rounded-lg p-2 text-center">
                <div className="text-slate-500">Feed</div>
                <div className="text-green-400 font-bold">● LIVE</div>
              </div>
              <div className="bg-card border border-border rounded-lg p-2 text-center">
                <div className="text-slate-500">Stocks</div>
                <div className="text-blue-400 font-bold">50 / 50</div>
              </div>
            </div>
            <button
              onClick={handleDisconnect}
              disabled={loading}
              className="w-full py-2 rounded-xl text-sm font-bold bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20 transition-colors disabled:opacity-40"
            >
              {loading ? 'Disconnecting…' : '⏏ Disconnect'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* How to get token */}
            <div className="bg-slate-800/60 rounded-xl p-3 text-[10px] space-y-2 border border-border">
              <div className="font-bold text-slate-300">How to get your access token:</div>
              <div className="space-y-1 text-slate-400">
                <div>1. Login at <span className="text-blue-400">kite.zerodha.com/connect/login?api_key=YOUR_KEY&v=3</span></div>
                <div>2. After login, Zerodha redirects with a <span className="text-slate-300">request_token</span></div>
                <div>3. Exchange it for an <span className="text-slate-300">access_token</span> via Kite API</div>
                <div>4. Token is valid for the trading day — resets at <span className="text-slate-300">6:00 AM IST</span></div>
                <div className="text-slate-500 pt-1">API Key is in your Zerodha developer console at <span className="text-blue-400">developers.kite.trade</span></div>
              </div>
            </div>

            <div>
              <label className="text-[9px] uppercase tracking-wider text-slate-400 block mb-1">
                API Key
              </label>
              <input
                type="text"
                value={apiKey}
                onChange={e => { setApiKey(e.target.value); setError('') }}
                placeholder="Your Zerodha API key (e.g. abc123xyz)"
                className="w-full bg-card border border-border rounded-lg px-3 py-2 text-xs font-mono text-slate-300 placeholder-slate-600 focus:outline-none focus:border-blue-500/50 transition-colors"
              />
            </div>

            <div>
              <label className="text-[9px] uppercase tracking-wider text-slate-400 block mb-1">
                Access Token
              </label>
              <textarea
                rows={3}
                value={accessToken}
                onChange={e => { setAccessToken(e.target.value); setError('') }}
                placeholder="Paste your Zerodha access token here…"
                className="w-full bg-card border border-border rounded-lg px-3 py-2 text-xs font-mono text-slate-300 placeholder-slate-600 resize-none focus:outline-none focus:border-blue-500/50 transition-colors"
              />
            </div>

            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-[10px] text-red-400">
                ⚠ {error}
              </div>
            )}
            {status && (
              <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg px-3 py-2 text-[10px] text-blue-400">
                ⟳ {status}
              </div>
            )}

            <button
              onClick={handleConnect}
              disabled={loading || !apiKey.trim() || !accessToken.trim()}
              className="w-full py-2.5 rounded-xl text-sm font-bold bg-gradient-to-r from-blue-600 to-teal-600 text-white hover:from-blue-500 hover:to-teal-500 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {loading ? 'Connecting…' : '⚡ Connect Zerodha Live Feed'}
            </button>

            <div className="text-center">
              <button
                onClick={onClose}
                className="text-[9px] text-slate-500 hover:text-slate-400 underline"
              >
                Continue with simulation instead
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
