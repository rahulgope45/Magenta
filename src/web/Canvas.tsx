import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type Ref, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { dropIndex, dropLine, far, moved, resized, type Box, type Handle, type Point } from './drag.ts'
import type { Change } from './Editor.tsx'
import type { Layout } from './generated/Layout.ts'
import { Editing, NodeView, type TextEdit } from './NodeView.tsx'
import { layoutAround, overlay, type Preview, type Tree } from './tree.ts'

const START = { x: 48, y: 48, zoom: 1 }

export type View = {
  reset: () => void
  /** Shows where a layer is, while the user points at it in the layer list. */
  point: (id: string | null) => void
}

/** A press of the pointer, which becomes a drag once it goes far enough. */
type Press = {
  pointer: number
  from: Point
  at: Point
  /** Where the canvas was. It can be scrolled during a drag. */
  view: typeof START
  /** The layer under the pointer, which a click selects. */
  under: string | null
  drag: { id: string; parent: string | null; layout: Layout; box: Box; handle: Handle | null } | null
  dragging: boolean
}

const idOf = (el: Element | null | undefined) => el?.closest('[data-id]')?.getAttribute('data-id') ?? null
const HANDLES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const

const World = memo(function World({ tree }: { tree: Tree }) {
  return tree.roots.map((branch) => <NodeView key={branch.node.id} branch={branch} tokens={tree.tokens} styles={tree.styles} />)
})

type Props = {
  tree: Tree
  /** What the user is changing, drawn over the saved design. */
  preview: Preview | null
  setPreview: (preview: Preview | null) => void
  change: Change
  /** Puts a layer in another place in the frame it is in. */
  reorder: (id: string, parent: string, index: number) => void
  /** Shows a message about something that could not go on. */
  fail: (message: string) => void
  selected: string | null
  select: (id: string | null) => void
  /** Selects what a press was on, once it ends. */
  pick: (id: string | null) => void
  /** Shows how far the canvas is zoomed. */
  percent: RefObject<HTMLElement | null>
  ref: Ref<View>
}

export function Canvas(props: Props) {
  const { tree, preview, selected, pick, percent, ref } = props
  const shown = useMemo(() => overlay(tree, preview), [tree, preview])
  const canvas = useRef<HTMLElement>(null), world = useRef<HTMLDivElement>(null), outline = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null), hint = useRef<HTMLDivElement>(null)
  // Not React state: moving the canvas must not render anything again.
  const view = useRef(START), frame = useRef(0), press = useRef<Press | null>(null)
  // What the handlers of the pointer see, which outlive the render they were made in.
  const now = useRef({ ...props, shown })
  useLayoutEffect(() => { now.current = { ...props, shown } })

  const place = useCallback(() => {
    const { x, y, zoom } = view.current
    world.current!.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`
    percent.current!.textContent = `${Math.round(zoom * 100)}%`
    for (const box of [outline.current!, hint.current!]) {
      const target = box.dataset.for && canvas.current!.querySelector(`[data-id="${box.dataset.for}"]`)
      box.hidden = !target
      if (!target) continue
      const a = target.getBoundingClientRect(), b = canvas.current!.getBoundingClientRect()
      Object.assign(box.style, { left: `${a.x - b.x}px`, top: `${a.y - b.y}px`, width: `${a.width}px`, height: `${a.height}px` })
      // Three handles fit from here, so a text of one line still has one for its width.
      box.toggleAttribute('data-narrow', a.width < 20)
      box.toggleAttribute('data-low', a.height < 20)
    }
  }, [percent])

  const element = (id: string) => canvas.current!.querySelector<HTMLElement>(`[data-id="${id}"]`)
  /** How far the pointer went on the design itself, also when the canvas moved or was zoomed. */
  const distance = ({ from, at, view: old }: Press): Point => {
    const { x, y } = canvas.current!.getBoundingClientRect(), v = view.current
    return {
      x: (at.x - x - v.x) / v.zoom - (from.x - x - old.x) / old.zoom,
      y: (at.y - y - v.y) / v.zoom - (from.y - y - old.y) / old.zoom,
    }
  }
  /** What a drag has changed so far: a place in a row or column, or properties. */
  const result = (p: Press, { id, parent, layout, box, handle }: NonNullable<Press['drag']>) => {
    if (handle) return { props: resized(box, distance(p), handle) }
    if (layout === 'none' || !parent) return { props: moved(box, distance(p)) }
    const all = [...element(parent)!.children], own = all.findIndex((el) => el.getAttribute('data-id') === id)
    const siblings = all.filter((_, i) => i !== own).map((el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    })
    const index = dropIndex(siblings, p.at, layout)
    return { index: index === own ? null : index, line: dropLine(siblings, index, layout) }
  }
  /** Ends the press, whatever came of it. The preview stays for whoever saves it. */
  const release = () => {
    const p = press.current
    press.current = null
    line.current!.hidden = true
    canvas.current!.removeAttribute('data-dragging')
    if (p?.drag) element(p.drag.id)?.removeAttribute('data-dragged')
    if (p && canvas.current!.hasPointerCapture(p.pointer)) canvas.current!.releasePointerCapture(p.pointer)
  }
  const cancel = () => {
    if (press.current?.dragging) now.current.setPreview(null)
    release()
  }
  const drag = () => {
    const p = press.current
    if (!p?.drag || !(p.dragging ||= far(p.from, p.at))) return
    const { id, handle, layout } = p.drag, found = result(p, p.drag)
    canvas.current!.dataset.dragging = ''
    if (found.props) {
      // Drawn at once, so that the layer and the pointer are in the same picture.
      return flushSync(() => { now.current.select(id); now.current.setPreview({ id, props: found.props }) })
    }
    if (now.current.selected !== id) now.current.select(id)
    if (!handle && layout !== 'none') element(id)?.setAttribute('data-dragged', '')
    const box = line.current!, { x, y } = canvas.current!.getBoundingClientRect(), at = found.line
    box.hidden = found.index === null
    Object.assign(box.style, { left: `${at.x - x - 1}px`, top: `${at.y - y - 1}px`, width: `${at.w + 2}px`, height: `${at.h + 2}px` })
  }
  // However many events arrive, the canvas and what is dragged move once per frame.
  const soon = useCallback(() => {
    frame.current ||= requestAnimationFrame(() => { frame.current = 0; place(); drag() })
  }, [place])
  const move = useCallback((next: typeof START) => { view.current = next; soon() }, [soon])

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || press.current) return
    const target = e.target as Element, under = idOf(target), grip = target.closest('[data-handle]')?.getAttribute('data-handle')
    // Inside the selected layer, that one is meant. It may be hidden under what is in it.
    const inside = selected && element(selected)?.contains(target), id = grip || inside ? selected : under
    const node = id ? shown.branches.get(id)?.node : undefined, el = id && node ? element(id) : null
    const at = { x: e.clientX, y: e.clientY }
    let dragged: Press['drag'] = null
    if (id && node && el) {
      const r = el.getBoundingClientRect(), { zoom } = view.current, [x, y] = (grip ?? '0 0').split(' ').map(Number)
      const box = {
        x: node.x, y: node.y,
        // Rounded, because a zoomed box has a few thousandths too much.
        w: typeof node.w === 'number' ? node.w : Math.round(r.width / zoom * 100) / 100,
        h: typeof node.h === 'number' ? node.h : Math.round(r.height / zoom * 100) / 100,
      }
      dragged = { id, parent: tree.parents.get(id) ?? null, layout: layoutAround(tree, id), box, handle: grip ? { x, y } as Handle : null }
    }
    press.current = { pointer: e.pointerId, from: at, at, view: view.current, under: grip ? selected : under, drag: dragged, dragging: false }
    canvas.current!.setPointerCapture(e.pointerId)
  }
  const go = (e: PointerEvent) => {
    const p = press.current
    if (p?.pointer !== e.pointerId) return
    // The button was let go where nobody could tell, such as in another window.
    if (!e.buttons) return cancel()
    p.at = { x: e.clientX, y: e.clientY }
    soon()
  }
  const up = (e: PointerEvent) => {
    const p = press.current
    if (p?.pointer !== e.pointerId || e.button !== 0) return
    p.at = { x: e.clientX, y: e.clientY }
    if (!p.dragging && !far(p.from, p.at)) { release(); return pick(p.under) }
    const found = p.drag && result(p, p.drag)
    release()
    if (!p.drag || !found) return
    const { id, parent } = p.drag
    pick(id)
    if (found.props) void props.change(id, found.props)
    else if (parent && found.index !== null) props.reorder(id, parent, found.index)
  }
  useEffect(() => {
    // Before the editor hears it, which would clear the selection.
    const escape = (e: KeyboardEvent) => {
      if (!press.current || !['Escape', 'Delete', 'Backspace'].includes(e.key)) return
      e.stopPropagation()
      // A layer is not deleted while it is dragged.
      if (e.key === 'Escape') cancel()
    }
    addEventListener('keydown', escape, true)
    return () => removeEventListener('keydown', escape, true)
  }, [])
  useEffect(() => {
    const p = press.current
    if (!p?.drag) return
    const { id, parent, layout } = p.drag
    if (tree.branches.has(id) && (tree.parents.get(id) ?? null) === parent && layoutAround(tree, id) === layout) return
    const { dragging } = p
    cancel()
    if (dragging) now.current.fail('This layer was deleted or moved while you were dragging it.')
  }, [tree])

  const [editing, setEditing] = useState<TextEdit | null>(null)
  /** What was typed but could not be saved. */
  const [refused, setRefused] = useState<{ id: string; text: string }[]>([])
  const write = (id: string, typed: string | null = null) => setEditing({
    id, typed,
    done: (text) => {
      setEditing(null)
      if (text === null) return
      void now.current.change(id, { text }).then((worked) => {
        setRefused((old) => [...old.filter((r) => r.id !== id), ...(worked ? [] : [{ id, text }])])
      })
    },
  })
  // It is not thrown away, but opens again once no other text is being edited.
  useEffect(() => {
    const [first, ...rest] = refused
    if (editing || !first) return
    setRefused(rest)
    if (tree.branches.has(first.id)) write(first.id, first.text)
  }, [refused, editing, tree])
  const open = (e: MouseEvent) => {
    // The press has just tried to save this one. It could not be, so it is open again.
    if (typeof editing?.typed === 'string') return
    // Not the target of the event, which is the canvas itself while it has the pointer.
    const at = document.elementFromPoint(e.clientX, e.clientY), id = at?.closest('[data-handle]') ? selected : idOf(at)
    if (id && tree.branches.get(id)?.node.type === 'text') write(id)
  }
  useEffect(() => {
    if (!editing || tree.branches.has(editing.id)) return
    setEditing(null)
    now.current.fail('This layer was deleted while you were editing it.')
  }, [tree, editing])

  useImperativeHandle(ref, () => ({
    reset: () => move(START),
    point: (id) => { hint.current!.dataset.for = id ?? ''; place() },
  }), [move, place])
  useLayoutEffect(place, [place, selected, shown, editing])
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

  // In a row or column the frame decides where a layer starts.
  const free = !!selected && layoutAround(tree, selected) === 'none'
  return (
    <main ref={canvas} onPointerDown={down} onPointerMove={go} onPointerUp={up} onPointerCancel={cancel} onDoubleClick={open} onInput={place}>
      {!tree.roots.length && <p className="empty">This design is empty.</p>}
      <div ref={world} className="world"><Editing value={editing}><World tree={shown} /></Editing></div>
      <div ref={outline} className="outline" data-for={selected ?? ''} hidden>
        {!editing && HANDLES.filter(([x, y]) => free || (x >= 0 && y >= 0)).map(([x, y]) => <i key={`${x} ${y}`} data-handle={`${x} ${y}`} />)}
      </div>
      <div ref={hint} className="hint" hidden />
      <div ref={line} className="drop" hidden />
    </main>
  )
}
