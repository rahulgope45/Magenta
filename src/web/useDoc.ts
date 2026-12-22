import { useEffect, useState } from 'react'
import type { Doc } from '../core/schema.ts'

/** The live document, or null until the server answers. Reconnects by itself. */
export function useDoc() {
  const [doc, setDoc] = useState<Doc | null>(null)
  const [online, setOnline] = useState(false)
  useEffect(() => {
    let socket: WebSocket, timer: ReturnType<typeof setTimeout>, stopped = false
    const connect = () => {
      socket = new WebSocket(`ws://${location.host}/ws`)
      socket.onmessage = (e) => { setDoc(JSON.parse(e.data)); setOnline(true) }
      socket.onclose = () => { if (stopped) return; setOnline(false); timer = setTimeout(connect, 1000) }
    }
    connect()
    return () => { stopped = true; clearTimeout(timer); socket.close() }
  }, [])
  return { doc, online }
}

export const post = (path: 'ops' | 'undo' | 'redo', data: unknown = {}) =>
  fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
