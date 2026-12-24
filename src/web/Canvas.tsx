import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type Ref, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { dropIndex, dropLine, far, moved, resized, type Box, type Handle, type Point } from './drag.ts'
import type { Change } from './Editor.tsx'
import type { Gradient } from './generated/Gradient.ts'
import type { Layout } from './generated/Layout.ts'
import type { Node } from './generated/Node.ts'
import { aim, css, ends } from './gradient.ts'
import { Editing, NodeView, type TextEdit } from './NodeView.tsx'
import { leaveField } from './typing.ts'
import { isSlow, layoutAround, overlay, type Preview, type Tree } from './tree.ts'

const START = { x: 48, y: 48, zoom: 1 }
/** How long after its last move the canvas counts as still, in milliseconds. */
const STILL = 200

export type View = {
  reset: () => void
  /** Shows where a layer is, while the user points at it in the layer list. */
  point: (id: string | null) => void
}

/** The property with a gradient whose ends can be dragged. */
export type Painted = 'fill' | 'stroke' | 'color'
/** An end of a gradient, and how the gradient was before. */
type End = { which: 0 | 1; painted: Painted; fill: Gradient }

/** A press of the pointer, which becomes a drag once it goes far enough. */
type Press = {
  pointer: number
  from: Point
  at: Point
  /** Where the canvas was. It can be scrolled during a drag. */
  view: typeof START
  /** The layer under the pointer, which a click selects. */
  under: string | null
  drag: { id: string; parent: string | null; layout: Layout; box: Box; handle: Handle | null; end: End | null } | null
  dragging: boolean
}

const idOf = (el: Element | null | undefined) => el?.closest('[data-id]')?.getAttribute('data-id') ?? null
const HANDLES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const

/** Where a gradient is drawn: the whole box, or what a vector fills of it. */
function area(node: Node, { x, y, width, height }: DOMRect): Box {
  if (node.type !== 'vector') return { x, y, w: width, h: height }
  const [, , w, h] = node.viewBox, scale = Math.min(width / w, height / h)
  return { x: x + (width - w * scale) / 2, y: y + (height - h * scale) / 2, w: w * scale, h: h * scale }
}
const gradientOf = (node: Node | undefined, painted: Painted | null): Gradient | null => {
  const fill = node && painted && (node as { [key in Painted]?: unknown })[painted]
  return fill && typeof fill === 'object' ? fill as Gradient : null
}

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
  /** What of the selected layer has its gradient open in the panel. */
  painted: Painted | null
  select: (id: string | null) => void
  /** Selects what a press was on, once it ends. */
  pick: (id: string | null) => void
  /** Shows how far the canvas is zoomed. */
  percent: RefObject<HTMLElement | null>
  ref: Ref<View>
}

export function Canvas(props: Props) {
  const { tree, preview, selected, painted, pick, percent, ref } = props
  const shown = useMemo(() => overlay(tree, preview), [tree, preview])
  const canvas = useRef<HTMLElement>(null), world = useRef<HTMLDivElement>(null), outline = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null), hint = useRef<HTMLDivElement>(null), aimed = useRef<HTMLDivElement>(null)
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
    if (!aimed.current) return
    const { shown, selected, painted } = now.current, node = shown.branches.get(selected ?? '')?.node, fill = gradientOf(node, painted)
    const target = selected && canvas.current!.querySelector(`[data-id="${selected}"]`)
    aimed.current.hidden = !fill || !target
    if (!node || !fill || !target) return
    const box = area(node, target.getBoundingClientRect()), b = canvas.current!.getBoundingClientRect(), [line, ...points] = aimed.current.children as unknown as HTMLElement[]
    const [from, to] = ends(fill, box.w, box.h).map(([x, y]) => [box.x - b.x + x, box.y - b.y + y]) as [[number, number], [number, number]]
    Object.assign(line!.style, { left: `${from[0]}px`, top: `${from[1]}px`, width: `${Math.hypot(to[0] - from[0], to[1] - from[1])}px`, rotate: `${Math.atan2(to[1] - from[1], to[0] - from[0])}rad` })
    points.forEach((point, i) => Object.assign(point.style, { left: `${[from, to][i]![0]}px`, top: `${[from, to][i]![1]}px` }))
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
  const result = (p: Press, { id, parent, layout, box, handle, end }: NonNullable<Press['drag']>) => {
    if (end) {
      const at = area(now.current.shown.branches.get(id)!.node, element(id)!.getBoundingClientRect())
      return { props: { [end.painted]: aim(end.fill, end.which, [p.at.x - at.x, p.at.y - at.y], at.w, at.h) } }
    }
    if (handle) return { props: resized(box, distance(p), handle) }
    if (layout === 'none' || !parent) return { props: moved(box, distance(p)) }
    // Without what draws the stroke, which is no layer.
    const all = [...element(parent)!.children].filter((el) => el.hasAttribute('data-id')), own = all.findIndex((el) => el.getAttribute('data-id') === id)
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
  const slow = useMemo(() => isSlow(tree), [tree]), still = useRef<ReturnType<typeof setTimeout>>(undefined)
  const move = useCallback((next: typeof START) => {
    view.current = next
    soon()
    if (!slow) return
    // Drawn once and then only moved. Not for good, because a layer that is zoomed in later stays blurred.
    world.current!.style.willChange = 'transform'
    clearTimeout(still.current)
    still.current = setTimeout(() => { world.current!.style.willChange = '' }, STILL)
  }, [soon, slow])
  useEffect(() => () => {
    clearTimeout(still.current)
    if (world.current) world.current.style.willChange = ''
  }, [slow])

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || press.current) return
    const target = e.target as Element, under = idOf(target), grip = target.closest('[data-handle]')?.getAttribute('data-handle')
    const which = target.getAttribute('data-end'), held = grip ?? which
    // A color that is still being typed belongs to the gradient that is dragged.
    if (which) leaveField()
    const { shown } = now.current
    // Inside the selected layer, that one is meant. It may be hidden under what is in it.
    const inside = selected && element(selected)?.contains(target), id = held || inside ? selected : under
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
      dragged = { id, parent: tree.parents.get(id) ?? null, layout: layoutAround(tree, id), box, handle: grip ? { x, y } as Handle : null,
        end: which && painted ? { which: Number(which) as 0 | 1, painted, fill: gradientOf(node, painted)! } : null }
    }
    press.current = { pointer: e.pointerId, from: at, at, view: view.current, under: held ? selected : under, drag: dragged, dragging: false }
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
    const at = document.elementFromPoint(e.clientX, e.clientY), id = at?.closest('[data-handle], [data-end]') ? selected : idOf(at)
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
  useLayoutEffect(place, [place, selected, painted, shown, editing])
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
  const aiming = !editing && gradientOf(shown.branches.get(selected ?? '')?.node, painted)
  const free = !!selected && layoutAround(tree, selected) === 'none'
  return (
    <main ref={canvas} onPointerDown={down} onPointerMove={go} onPointerUp={up} onPointerCancel={cancel} onDoubleClick={open} onInput={place}>
      {!tree.roots.length && <p className="empty">This design is empty.</p>}
      <div ref={world} className="world"><Editing value={editing}><World tree={shown} /></Editing></div>
      <div ref={outline} className="outline" data-for={selected ?? ''} hidden>
        {!editing && !aiming && HANDLES.filter(([x, y]) => free || (x >= 0 && y >= 0)).map(([x, y]) => <i key={`${x} ${y}`} data-handle={`${x} ${y}`} />)}
      </div>
      {aiming && <div ref={aimed} className="aim"><b /><i data-end="0" style={{ background: css(shown.tokens, aiming.stops[0]!.color) }} /><i data-end="1" style={{ background: css(shown.tokens, aiming.stops.at(-1)!.color) }} /></div>}
      <div ref={hint} className="hint" hidden />
      <div ref={line} className="drop" hidden />
    </main>
  )
}
