import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { closeDesign, redo, select, undo, type Shown } from './design.ts'
import { NodeView } from './NodeView.tsx'
import type { Branch, Tree } from './tree.ts'

type Run = (action: Promise<void>) => void
const START = { x: 48, y: 48, zoom: 1 }

const Layer = memo(function Layer({ branch, depth, selected, select }: { branch: Branch; depth: number; selected: string | null; select: (id: string) => void }) {
  const { node, children } = branch
  return (
    <div>
      <button className="layer" aria-pressed={node.id === selected} style={{ paddingLeft: 12 + depth * 14 }} onClick={() => select(node.id)}>{node.name}</button>
      {children.map((c) => <Layer key={c.node.id} branch={c} depth={depth + 1} selected={selected} select={select} />)}
    </div>
  )
})

const World = memo(function World({ tree }: { tree: Tree }) {
  return tree.roots.map((branch) => <NodeView key={branch.node.id} branch={branch} tokens={tree.tokens} />)
})

export function Editor({ design, run }: { design: NonNullable<Shown['design']>; run: Run }) {
  const { name, tree } = design
  const [selected, setSelected] = useState<string | null>(null)
  const canvas = useRef<HTMLElement>(null), world = useRef<HTMLDivElement>(null)
  const outline = useRef<HTMLDivElement>(null), percent = useRef<HTMLButtonElement>(null)
  // Not React state: moving the canvas must not render anything again.
  const view = useRef(START), frame = useRef(0)

  const place = useCallback(() => {
    const { x, y, zoom } = view.current, box = outline.current!
    world.current!.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`
    percent.current!.textContent = `${Math.round(zoom * 100)}%`
    const target = box.dataset.for && canvas.current!.querySelector(`[data-id="${box.dataset.for}"]`)
    box.hidden = !target
    if (!target) return
    const a = target.getBoundingClientRect(), b = canvas.current!.getBoundingClientRect()
    Object.assign(box.style, { left: `${a.x - b.x}px`, top: `${a.y - b.y}px`, width: `${a.width}px`, height: `${a.height}px` })
  }, [])
  // However many wheel events arrive, the canvas moves once per frame.
  const move = useCallback((next: typeof START) => {
    view.current = next
    frame.current ||= requestAnimationFrame(() => { frame.current = 0; place() })
  }, [place])

  useLayoutEffect(place, [place, selected, tree])
  // The user is not waiting for this, and whatever breaks it also breaks their next action, which says so.
  useEffect(() => { select(selected).catch(() => {}) }, [selected])
  useEffect(() => {
    const el = canvas.current!
    // Added by hand because React's wheel listener cannot stop the page from zooming.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = view.current
      if (!e.ctrlKey && !e.metaKey) return move({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })
      const box = el.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top
      const zoom = Math.min(8, Math.max(0.1, v.zoom * Math.exp(-e.deltaY * 0.002))), k = zoom / v.zoom
      move({ zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k })
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null)
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      run(e.shiftKey ? redo() : undo())
    }
    // The outline is placed by hand, so it also has to follow the window's size and late fonts.
    const resized = new ResizeObserver(place)
    resized.observe(el)
    void document.fonts.ready.then(() => { if (outline.current) place() })
    el.addEventListener('wheel', wheel, { passive: false })
    addEventListener('keydown', key)
    return () => {
      cancelAnimationFrame(frame.current)
      resized.disconnect()
      el.removeEventListener('wheel', wheel)
      removeEventListener('keydown', key)
    }
  }, [move, place, run])

  const node = selected ? tree.branches.get(selected)?.node : undefined
  return (
    <div className="app">
      <header>
        <button onClick={() => run(closeDesign())}>All designs</button>
        <strong>{name}</strong>
        <button onClick={() => run(undo())}>Undo</button>
        <button onClick={() => run(redo())}>Redo</button>
        <button ref={percent} title="Back to 100%" onClick={() => move(START)} />
      </header>
      <nav aria-label="Layers">{tree.roots.map((branch) => <Layer key={branch.node.id} branch={branch} depth={0} selected={selected} select={setSelected} />)}</nav>
      <main ref={canvas} onClick={(e) => setSelected((e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? null)}>
        {!tree.roots.length && <p className="empty">This design is empty.</p>}
        <div ref={world} className="world"><World tree={tree} /></div>
        <div ref={outline} className="outline" data-for={selected ?? ''} hidden />
      </main>
      <aside aria-label="Properties">
        {node ? <dl>{Object.entries(node).filter(([k]) => k !== 'children').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd></div>)}</dl>
          : <p>Select a layer to see its properties.</p>}
      </aside>
    </div>
  )
}
