import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref, type RefObject } from 'react'
import { NodeView } from './NodeView.tsx'
import { overlay, type Preview, type Tree } from './tree.ts'

const START = { x: 48, y: 48, zoom: 1 }

export type View = { reset: () => void }

const World = memo(function World({ tree }: { tree: Tree }) {
  return tree.roots.map((branch) => <NodeView key={branch.node.id} branch={branch} tokens={tree.tokens} />)
})

type Props = {
  tree: Tree
  /** What the user is changing, drawn over the saved design. */
  preview: Preview | null
  selected: string | null
  select: (id: string | null) => void
  /** Shows how far the canvas is zoomed. */
  percent: RefObject<HTMLElement | null>
  ref: Ref<View>
}

export function Canvas({ tree, preview, selected, select, percent, ref }: Props) {
  const shown = useMemo(() => overlay(tree, preview), [tree, preview])
  const canvas = useRef<HTMLElement>(null), world = useRef<HTMLDivElement>(null), outline = useRef<HTMLDivElement>(null)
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
  }, [percent])
  // However many wheel events arrive, the canvas moves once per frame.
  const move = useCallback((next: typeof START) => {
    view.current = next
    frame.current ||= requestAnimationFrame(() => { frame.current = 0; place() })
  }, [place])

  useImperativeHandle(ref, () => ({ reset: () => move(START) }), [move])
  useLayoutEffect(place, [place, selected, shown])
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
    // The outline is placed by hand, so it also has to follow the window's size and late fonts.
    const resized = new ResizeObserver(place)
    resized.observe(el)
    void document.fonts.ready.then(() => { if (outline.current) place() })
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      resized.disconnect()
      el.removeEventListener('wheel', wheel)
    }
  }, [move, place])

  return (
    <main ref={canvas} onClick={(e) => select((e.target as Element).closest('[data-id]')?.getAttribute('data-id') ?? null)}>
      {!tree.roots.length && <p className="empty">This design is empty.</p>}
      <div ref={world} className="world"><World tree={shown} /></div>
      <div ref={outline} className="outline" data-for={selected ?? ''} hidden />
    </main>
  )
}
