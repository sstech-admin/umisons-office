import { useEffect, useRef, useCallback } from 'react'
import { useAlgoStore, setWsSend } from '../store/algoStore'

const WS_URL = `ws://${window.location.host}/ws`
const RECONNECT_DELAY = 3000

export function useAlgoWS() {
  const ws = useRef(null)
  const reconnectTimer = useRef(null)
  const { applyServerState, addLog, setWsConnected, setAiTips, setAiStatus } = useAlgoStore()

  const connect = useCallback(() => {
    if (ws.current?.readyState === WebSocket.OPEN) return

    ws.current = new WebSocket(WS_URL)

    ws.current.onopen = () => {
      setWsConnected(true)
      addLog('Connected to backend server', 'INFO')
    }

    ws.current.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data)
        if (data.type === 'state') {
          applyServerState(data)
        } else if (data.type === 'log') {
          addLog(data.msg || data.message, data.level || 'INFO')
        } else if (data.type === 'ai_tips') {
          setAiTips(data.data || data)
          setAiStatus({ connected: data.connected, model: data.model, has_key: data.has_key, is_calling: data.is_calling, message: data.message || '' })
        } else if (data.type === 'ai_status') {
          setAiStatus({ connected: data.connected, model: data.model, has_key: data.has_key, is_calling: data.is_calling, message: data.message || '' })
        }
      } catch (e) {
        console.warn('WS parse error', e)
      }
    }

    ws.current.onclose = () => {
      setWsConnected(false)
      setWsSend(null)
      addLog('Backend disconnected — reconnecting...', 'WARN')
      reconnectTimer.current = setTimeout(connect, RECONNECT_DELAY)
    }

    ws.current.onerror = () => {
      ws.current?.close()
    }
  }, [applyServerState, addLog, setWsConnected, setAiTips, setAiStatus])

  useEffect(() => {
    connect()
    return () => {
      clearTimeout(reconnectTimer.current)
      ws.current?.close()
    }
  }, [connect])

  const send = useCallback((data) => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify(data))
    }
  }, [])

  // Register send globally so store can use it
  useEffect(() => {
    setWsSend(send)
    return () => setWsSend(null)
  }, [send])

  return { send }
}
