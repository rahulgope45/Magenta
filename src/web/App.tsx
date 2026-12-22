import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Doc } from '../core/schema.ts'
import { NodeView } from './NodeView.tsx'
import { post, useDoc } from './useDoc.ts'

type View = { x: number; y: number; zoom: number }

function Layers({ doc, ids, depth = 0, selected, select }: { doc: Doc; ids: string[]; depth?: number; selected: string | null; select: (id: string) => void }) {
  return ids.map((id) => {
    const node = doc.nodes[id]
    if (!node) return null
    return (
      <div key={id}>
        <button className="layer" aria-pressed={id === selected} style={{ paddingLeft: 12 + depth * 14 }} onClick={() => select(id)}>{node.name}</button>
        {node.type === 'frame' && <Layers doc={doc} ids={node.children} depth={depth + 1} selected={selected} select={select} />}
      </div>
    )
  })
}

export function App() {
  const { doc, online } = useDoc()
  const [view, setView] = useState<View>({ x: 48, y: 48, zoom: 1 })
  const [selected, setSelected] = useState<string | null>(null)
  const [outline, setOutline] = useState<DOMRect | null>(null)
  const canvas = useRef<HTMLElement>(null)

  useEffect(() => {
    const el = canvas.current!
    // Added by hand because React's wheel listener cannot stop the page from zooming.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const box = el.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top
      setView((v) => {
        if (!e.ctrlKey && !e.metaKey) return { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }
        const zoom = Math.min(8, Math.max(0.1, v.zoom * Math.exp(-e.deltaY * 0.002))), k = zoom / v.zoom
        return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
      })
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null)
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      void post(e.shiftKey ? 'redo' : 'undo')
    }
    el.addEventListener('wheel', wheel, { passive: false })
    addEventListener('keydown', key)
    return () => { el.removeEventListener('wheel', wheel); removeEventListener('keydown', key) }
  }, [])

  useLayoutEffect(() => {
    const el = selected && canvas.current?.querySelector(`[data-id="${selected}"]`)
    if (!el) return setOutline(null)
    const a = el.getBoundingClientRect(), b = canvas.current!.getBoundingClientRect()
    setOutline(new DOMRect(a.x - b.x, a.y - b.y, a.width, a.height))
  }, [selected, view, doc])

  const node = selected ? doc?.nodes[selected] : undefined
  return (
    <div className="app">
      <header>
        <strong>{doc?.name ?? 'Magenta'}</strong>
        <span role="status">{online ? 'Saved on this computer' : 'Not connected. Is npm run dev running?'}</span>
        <button onClick={() => post('undo')}>Undo</button>
        <button onClick={() => post('redo')}>Redo</button>
        <button onClick={() => setView({ x: 48, y: 48, zoom: 1 })}>{Math.round(view.zoom * 100)}%</button>
      </header>
      <nav aria-label="Layers">{doc && <Layers doc={doc} ids={doc.roots} selected={selected} select={setSelected} />}</nav>
      <main ref={canvas} onClick={(e) => setSelected((e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? null)}>
        {doc && !doc.roots.length && <p className="empty">Nothing here yet. Ask your agent to draw something.</p>}
        <div className="world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          {doc?.roots.map((id) => <NodeView key={id} doc={doc} id={id} />)}
        </div>
        {outline && <div className="outline" style={{ left: outline.x, top: outline.y, width: outline.width, height: outline.height }} />}
      </main>
      <aside aria-label="Properties">
        {node ? <dl>{Object.entries(node).filter(([k]) => k !== 'children').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl>
          : <p>Select a layer to see its properties.</p>}
      </aside>
    </div>
  )
}
