import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type PointerEvent, type Ref, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { Writing } from './accents.ts'
import { CropBar } from './CropBar.tsx'
import { around, between, dropIndex, dropLine, far, moved, resized, tips, together, turned, type Box, type Handle, type Point } from './drag.ts'
import { dropped, holder, taker, under as frameOf, type Goal } from './drop.ts'
import { byHand, draw, freeId, isPen, picks, text as blank, UNSAVED, words, type Drawable, type New, type Pen, type Place, type Tool } from './draw.ts'
import type { Change, ChangeAll, Create, Save } from './Editor.tsx'
import type { Gradient } from './generated/Gradient.ts'
import type { Layout } from './generated/Layout.ts'
import type { Move } from './generated/Move.ts'
import type { Picture } from './generated/Picture.ts'
import { aim, area, css, ends } from './gradient.ts'
import { bounds, meant, sameLayers, snug, stretched, type Where } from './group.ts'
import { Editing, NodeView, type TextEdit } from './NodeView.tsx'
import { boxOf } from './measure.ts'
import { drawRuler, RULER, screenAround } from './ruler.ts'
import { alike, anchor, factor, scaled } from './scale.ts'
import { gatheredInLine, isEmpty, joined, outermost, toggled, touched } from './several.ts'
import { ALL, pulled, sticks, type Sides, type Sticks } from './snap.ts'
import { drawn, LOOKS, usable, type Dot, type Look } from './pen.ts'
import { leaveField } from './typing.ts'
import { cut, isSame, panned, traced, type Seen, zoomed, type Spot } from './picture.ts'
import { clipOf, landed } from './copy.ts'
import { ids as taken, inOrder, isSlow, layoutAround, overlay, placeAmong, turn, type Preview, type Tree } from './tree.ts'
import { fitting, next as nextSize, TOOLS, zoomedTo, type Lens, type Zoom } from './zoom.ts'
import { isVeil, kept, type GroupNode, type Node, type Saved } from './node.ts'

const START: Lens = { x: 48, y: 48, zoom: 1 }
/** How long after its last move the canvas counts as still, in milliseconds. */
const STILL = 200

/** Where the canvas of each page is. */
export type Spots = Map<string, Lens>

export type View = {
  zoom: (to: Zoom) => void
  /** Whether a drag moves the canvas, whatever tool is on. */
  hand: (on: boolean) => void
  /** Shows where a layer is, while the user points at it in the layer list. */
  point: (id: string | null) => void
  /** Where photos go that are dropped at a point of the window, or pasted when there is none. Null outside the canvas. */
  spot: (at: Point | null, many: boolean) => Spot | null
  /** Where everything at the top level is on the canvas. */
  frames: () => Box[]
  /** Where a layer is on the canvas. */
  where: Where
  /** Moves the canvas, and zooms out if it has to, so that all of a layer can be seen. */
  show: (id: string) => void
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
  view: Lens
  /** The layer under the pointer, which a click selects. */
  under: string | null
  drag: { id: string; parent: string | null; layout: Layout; box: Box; /** The layer as it was saved. */ saved: Saved; handle: Handle | null; end: End | null; /** Where it was turned to, when that is what is dragged. */ turned: number | null; /** The picture in it, when that is. */ crop: Picture | null; /** The end of a line that is dragged. */ tip: -1 | 1 | null; /** How it was turned before. */ angle: number; /** The design as it was with a box that fits, when a group is resized or turned. */ fitting: Tree | null } | null
  /** Several layers that are dragged: all that are selected, and those that move, which are either in one row or column or where they can be anywhere. */
  several: { all: string[]; /** The one that was pressed. */ main: string; flow: { parent: string; layout: 'row' | 'column'; ids: string[] } | null; free: { id: string; parent: string | null; x: number; y: number }[] } | null
  /** Where the layers that move were when the drag began, on the canvas. Null for a drag that changes something else. */
  carried: Map<string, ReturnType<Where>> | null
  /** What is made larger or smaller as a whole: the design and where everything was before that, the box with the handle, and the layers in it. */
  scale: { tree: Tree; ids: readonly string[]; where: Where; box: Box & { angle: number }; handle: Handle } | null
  /** What was selected before a box is drawn to select others. */
  sweep: readonly string[] | null
  /** Whether Shift was down at the start, which adds to the selection. */
  more: boolean
  /** What is drawn: where it goes, and the point there where the drag began. */
  fresh: { tool: Exclude<Tool, 'select' | 'scale'>; place: Place; from: Point; /** The same, level with what is near it. */ start: Point | null; /** How far the frame there is turned. */ outside: number; /** Where the hand went, on the canvas, for a pencil or brush. */ dots: Dot[]; /** The color and size of that line, whatever is chosen before it ends. */ look: Look | null; /** The photo that is drawn around, as it was then. */ on: Seen | null } | null
  dragging: boolean
  /** Whether Shift is down, which keeps things straight or square. */
  even: boolean
  /** Whether Alt is down, which leaves the layers where they are and drags copies. */
  copy: boolean
  /** Whether Ctrl is down, which lets nothing stick. */
  loose: boolean
  /** What is dragged, as it was on the canvas, and which sides of it. Null for what sticks to nothing, such as a turned layer that is resized. */
  held?: { box: Box; sides: Sides } | null
  /** What it can stick to. It is measured once for each frame that it is dragged to. */
  there?: { key: string; sticks: Sticks }
  /** How much further it is than the pointer went, because it sticks to something. */
  pull: Point
}

const idOf = (el: Element | null | undefined) => el?.closest('[data-id]')?.getAttribute('data-id') ?? null
/** What is dragged and belongs to the selected layer, though it is not in it. */
const KNOBS = '[data-handle], [data-end], [data-turn], [data-tip]'
const HANDLES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const

/** The upright box around several, each turned around its own middle. */
const jointly = (all: (Box & { angle: number })[]) => bounds(all.map((at) => ({ ...at, rotation: at.angle, middle: middle(at) })))
const middle = ({ x, y, w, h }: Box): Point => ({ x: x + w / 2, y: y + h / 2 })
const ZERO = { x: 0, y: 0 }
/** The line around the part of a photo that comes in front, while it is drawn. */
const AROUND = '#0A84FF'
/** From how near something sticks, on the screen. */
const REACH = 6
const gradientOf = (node: Node | undefined, painted: Painted | null): Gradient | null => {
  const fill = node && painted && (node as { [key in Painted]?: unknown })[painted]
  return fill && typeof fill === 'object' ? fill as Gradient : null
}

const World = memo(function World({ tree }: { tree: Tree }) {
  return tree.roots.map((branch) => <NodeView key={branch.node.id} branch={branch} tokens={tree.tokens} styles={tree.styles} />)
})

type Props = {
  tree: Tree
  spots: Spots
  /** What the user is changing, drawn over the saved design. */
  preview: Preview | Preview[] | null
  setPreview: (preview: Preview | Preview[] | null) => void
  change: Change
  changeAll: ChangeAll
  /** Drawn instead, only to measure it. */
  trial: Tree | null
  /** Follows what the user does in a text while it is edited. */
  writing: (id: string) => Writing
  /** Puts layers in another place in the frame they are in. */
  reorder: (moves: Move[]) => void
  /** Puts layers in another frame, or on the canvas. Answers once that is on screen. */
  drop: Save
  /** Saves a new layer and selects it. Says whether it worked. */
  create: Create
  /** What a press does. */
  tool: Tool
  /** The color and size of the pencil or brush that is on. */
  look: Look | null
  /** Goes back to selecting. */
  done: () => void
  /** The tools, which are away while a picture is cropped. */
  children: ReactNode
  /** Shows a message about something that could not go on. */
  fail: (message: string) => void
  /** The same for work that went away with its page. */
  lost: (message: string) => void
  selection: readonly string[]
  /** What of the selected layer has its gradient open in the panel. */
  painted: Painted | null
  select: (ids: readonly string[]) => void
  /** Selects what a press was on, once it ends. */
  pick: (ids: readonly string[]) => void
  /** Whether there are rulers along the edges. */
  rulers: boolean
  /** Shows how far the canvas is zoomed. */
  percent: RefObject<HTMLElement | null>
  ref: Ref<View>
}

export function Canvas(props: Props) {
  const { tree, spots, preview, trial, selection, painted, pick, rulers, percent, tool, children, ref } = props
  const shown = useMemo(() => trial ?? overlay(tree, preview), [tree, preview, trial])
  /** The layer, if it is the only one. */
  const selected = selection.length === 1 ? selection[0]! : null
  const canvas = useRef<HTMLElement>(null), world = useRef<HTMLDivElement>(null), outline = useRef<HTMLDivElement>(null)
  const joint = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null), hint = useRef<HTMLDivElement>(null), aimed = useRef<HTMLDivElement>(null)
  const guides = useRef<HTMLDivElement>(null), others = useRef<HTMLDivElement>(null), sweeping = useRef<HTMLDivElement>(null), carrier = useRef<HTMLDivElement>(null)
  const across = useRef<HTMLCanvasElement>(null), along = useRef<HTMLCanvasElement>(null)
  // Not React state: moving the canvas must not render anything again.
  const view = useRef(spots.get(tree.page) ?? START), frame = useRef(0), press = useRef<Press | null>(null)
  /** The frame whose picture is being cropped. */
  const [cropping, setCropping] = useState<string | null>(null)
  // What the handlers of the pointer see, which outlive the render they were made in.
  const now = useRef({ ...props, shown, selected, cropping })
  useLayoutEffect(() => { now.current = { ...props, shown, selected, cropping } })

  const element = (id: string) => canvas.current!.querySelector<HTMLElement>(`[data-id="${id}"]`)
  /** All of them at once, for when many are needed. */
  const elements = () => new Map(Array.from(world.current!.querySelectorAll<HTMLElement>('[data-id]'), (el) => [el.dataset.id!, el]))
  /** The box around what is in a group, from the top left corner of the group. */
  const fitted = (id: string): Box | null => bounds(now.current.shown.branches.get(id)!.children.flatMap(({ node }) => {
    const el = element(node.id)
    if (!el) return []
    const own = getComputedStyle(el), w = parseFloat(own.width), h = parseFloat(own.height), box = (node.type === 'group' && fitted(node.id)) || { x: 0, y: 0, w, h }
    return { ...box, x: node.x + box.x, y: node.y + box.y, rotation: node.rotation, middle: { x: node.x + w / 2, y: node.y + h / 2 } }
  }))
  /** The box of a layer on the screen as if it was upright, and how far it is turned around its middle. The box of a group can be off. */
  const own = (el: Element, id: string): Box & { angle: number } => {
    const { x, y, width, height } = el.getBoundingClientRect(), angle = turn(now.current.shown, id)
    if (!angle) return { x, y, w: width, h: height, angle }
    // What the window measures is the upright box around it. That has the same middle, but not the same size.
    const css = getComputedStyle(el), { zoom } = view.current, w = parseFloat(css.width) * zoom, h = parseFloat(css.height) * zoom
    return { x: x + (width - w) / 2, y: y + (height - h) / 2, w, h, angle }
  }
  /** The same, but of a group the box around what is in it. */
  const upright = (el: Element, id: string): Box & { angle: number } => {
    const at = own(el, id), node = now.current.shown.branches.get(id)?.node, inside = node?.type === 'group' && fitted(id)
    if (!inside) return at
    // It is turned around the middle of the box that it has.
    const { zoom } = view.current, w = inside.w * zoom, h = inside.h * zoom
    const off = around({ x: (inside.x + inside.w / 2 - node.w / 2) * zoom, y: (inside.y + inside.h / 2 - node.h / 2) * zoom }, ZERO, at.angle), { x, y } = middle(at)
    return { x: x + off.x - w / 2, y: y + off.y - h / 2, w, h, angle: at.angle }
  }
  const where: Where = (id) => {
    const at = own(element(id)!, id), b = canvas.current!.getBoundingClientRect(), v = view.current
    return { x: (at.x - b.x - v.x) / v.zoom, y: (at.y - b.y - v.y) / v.zoom, w: at.w / v.zoom, h: at.h / v.zoom, angle: at.angle }
  }
  const place = useCallback(() => {
    const { x, y, zoom } = view.current
    world.current!.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`
    percent.current!.textContent = `${Math.round(zoom * 100)}%`
    const marks = [outline.current!, hint.current!, ...others.current!.children as unknown as HTMLElement[]], all = marks.length > 2 ? elements() : null
    // All of them are measured before any is placed. WebKit would work out the whole layout again for each.
    const b = canvas.current!.getBoundingClientRect(), places = marks.map((box) => {
      const id = box.dataset.for, target = id && (all ? all.get(id) : element(id))
      return target ? upright(target, id) : null
    })
    for (const [i, box] of marks.entries()) {
      const a = places[i]
      box.hidden = !a
      if (!a) continue
      Object.assign(box.style, { left: `${a.x - b.x}px`, top: `${a.y - b.y}px`, width: `${a.w}px`, height: `${a.h}px`, rotate: `${a.angle}deg` })
      // Three handles fit from here, so a text of one line still has one for its width.
      box.toggleAttribute('data-narrow', a.w < 20)
      box.toggleAttribute('data-low', a.h < 20)
    }
    const marked = jointly((places.length > 2 ? places.slice(2) : places.slice(0, 1)).flatMap((at) => at ?? []))
    if (across.current && along.current) {
      const { shown, selection } = now.current, screen = shown.branches.get(screenAround(shown, selection) ?? '')?.node ?? ZERO
      drawRuler(across.current, 'across', { zero: x + screen.x * zoom, zoom, length: b.width, marked: marked && [marked.x - b.x, marked.x - b.x + marked.w] })
      drawRuler(along.current, 'down', { zero: y + screen.y * zoom, zoom, length: b.height, marked: marked && [marked.y - b.y, marked.y - b.y + marked.h] })
    }
    if (joint.current) {
      const all = marked
      joint.current.hidden = !all
      if (all) Object.assign(joint.current.style, { left: `${all.x - b.x}px`, top: `${all.y - b.y}px`, width: `${all.w}px`, height: `${all.h}px` })
    }
    if (!aimed.current) return
    const { shown, selected, painted } = now.current, node = shown.branches.get(selected ?? '')?.node, fill = gradientOf(node, painted)
    const target = selected && element(selected)
    aimed.current.hidden = !fill || !target
    if (!node || !fill || !target) return
    const whole = upright(target, selected), box = area(node, whole, now.current.shown.tokens), [line, ...points] = aimed.current.children as unknown as HTMLElement[]
    const [from, to] = ends(fill, box.w, box.h).map(([x, y]) => {
      const at = around({ x: box.x + x, y: box.y + y }, middle(whole), whole.angle)
      return [at.x - b.x, at.y - b.y]
    }) as [[number, number], [number, number]]
    Object.assign(line!.style, { left: `${from[0]}px`, top: `${from[1]}px`, width: `${Math.hypot(to[0] - from[0], to[1] - from[1])}px`, rotate: `${Math.atan2(to[1] - from[1], to[0] - from[0])}rad` })
    points.forEach((point, i) => Object.assign(point.style, { left: `${[from, to][i]![0]}px`, top: `${[from, to][i]![1]}px` }))
  }, [percent])

  /** How far the pointer went on the design itself, also when the canvas moved or was zoomed. */
  const distance = ({ from, at, view: old }: Pick<Press, 'from' | 'at' | 'view'>): Point => {
    const { x, y } = canvas.current!.getBoundingClientRect(), v = view.current
    return {
      x: (at.x - x - v.x) / v.zoom - (from.x - x - old.x) / old.zoom,
      y: (at.y - y - v.y) / v.zoom - (from.y - y - old.y) / old.zoom,
    }
  }
  /** The same for what is dragged, which can stick to something near the pointer. */
  const went = (p: Press): Point => { const { x, y } = distance(p); return { x: x + p.pull.x, y: y + p.pull.y } }
  /** A box of the window as one on the canvas. */
  const onCanvas = ({ x, y, w, h }: Box): Box => {
    const b = canvas.current!.getBoundingClientRect(), v = view.current
    return { x: (x - b.x - v.x) / v.zoom, y: (y - b.y - v.y) / v.zoom, w: w / v.zoom, h: h / v.zoom }
  }
  /** What cropping needs to know: the picture as it is drawn, how large it is, and how large its frame. */
  const cropped = (id: string) => {
    const node = now.current.shown.branches.get(id)?.node, el = element(id), img = el?.querySelector<HTMLImageElement>('.photo img')
    if (node?.type !== 'frame' || !node.picture || !el || !img?.naturalWidth) return null
    const { width, height } = getComputedStyle(el)
    return { picture: node.picture, photo: { w: img.naturalWidth, h: img.naturalHeight }, frame: { w: parseFloat(width), h: parseFloat(height) } }
  }
  /** Zooms the picture that is cropped, around a point of the window or its middle. */
  const zoomPicture = (id: string, by: (zoom: number) => number, at?: Point) => {
    const found = cropped(id)
    if (!found) return
    const { picture, photo, frame } = found, box = upright(element(id)!, id), { x, y } = around(at ?? middle(box), middle(box), -box.angle), { zoom } = view.current
    const next = zoomed(picture, photo, frame, { x: (x - box.x) / zoom, y: (y - box.y) / zoom }, by(picture.zoom))
    // At once, because the wheel can turn several times before the next frame, and each goes on from the last.
    flushSync(() => now.current.setPreview({ id, props: { picture: next } }))
  }
  /** The place in a row or column at a point of the window, not counting the layer that is dragged, and the line to show there. */
  const slot = (parent: string, layout: 'row' | 'column', at: Point, without: readonly string[] = []) => {
    const { shown } = now.current, outside = turn(shown, parent)
    // As if the frame was upright, because then a row goes to the right and a column down.
    const rest = shown.branches.get(parent)!.children.map(({ node }) => node).filter(({ id }) => !without.includes(id)), siblings = rest.filter(({ free }) => !free).map((node) => {
      const { w, h, ...from } = upright(element(node.id)!, node.id), { x, y } = around(middle({ ...from, w, h }), ZERO, -outside)
      return { x: x - w / 2, y: y - h / 2, w, h }
    })
    const index = dropIndex(siblings, around(at, ZERO, -outside), layout), line = dropLine(siblings, index, layout), back = around(middle(line), ZERO, outside)
    return { index: placeAmong(rest, index), /** The same, counting only those in the layout. */ among: index, line: { ...line, x: back.x - line.w / 2, y: back.y - line.h / 2 }, outside }
  }
  /** The nearest frame around a layer, or that layer itself. */
  const frameAt = (id: string | null): string | null => (!id || now.current.shown.branches.get(id)?.node.type === 'frame' ? id : frameAt(now.current.shown.parents.get(id) ?? null))
  /** A point of the window as a place in a frame, or on the canvas. */
  const placeAt = (id: string | null, point: Point): { place: Place; at: Point } => {
    const box = canvas.current!.getBoundingClientRect(), v = view.current
    if (!id) return { place: { parent: null }, at: { x: (point.x - box.x - v.x) / v.zoom, y: (point.y - box.y - v.y) / v.zoom } }
    const el = upright(element(id)!, id), { x, y } = around(point, middle(el), -el.angle), { layout } = now.current.shown.branches.get(id)!.node as Extract<Node, { type: 'frame' }>
    return { place: { parent: id, ...(layout !== 'none' && { index: slot(id, layout, point).index }) }, at: { x: (x - el.x) / v.zoom, y: (y - el.y) / v.zoom } }
  }
  const spot: View['spot'] = (at, many) => {
    const { shown, selected } = now.current, box = canvas.current!.getBoundingClientRect(), v = view.current
    const point = at ?? middle({ x: box.x, y: box.y, w: box.width, h: box.height }), under = document.elementFromPoint(point.x, point.y)
    // Grain that is selected in the list takes no photo. What it lies in does.
    const chosen = selected && isVeil(shown.branches.get(selected)?.node) ? shown.parents.get(selected) ?? null : selected
    if (!canvas.current!.contains(under)) return null
    let id = frameAt(!at || under!.closest(KNOBS) ? chosen ?? idOf(under) : idOf(under))
    const { node, children } = shown.branches.get(id ?? '') ?? {}, outer = id ? shown.parents.get(id) ?? null : null
    if (id && node?.type === 'frame') {
      // Pasting twice gives two photos, but one that is dropped on another takes its place.
      const takes = node.picture ? at !== null : !children!.length && (outer !== null || (!at && id === selected))
      if (takes && !many) {
        const { w, h } = upright(element(id)!, id), empty = !children!.length
        return { into: id, box: { w: empty && node.w === 'hug' ? null : w / v.zoom, h: empty && node.h === 'hug' ? null : h / v.zoom } }
      }
      if (takes || node.picture) id = frameAt(outer)
    }
    const { place, at: { x, y } } = placeAt(id, point)
    // By its name, because another page can be open once the photos are there.
    if (!id) return { parent: shown.page, x, y, room: null }
    const el = upright(element(id)!, id), parent = shown.branches.get(id)!.node as Extract<Node, { type: 'frame' }>
    // Only a row or column keeps its padding free. One that hugs grows with the photo.
    const css = getComputedStyle(element(id)!), kept = (...sides: string[]) => (parent.layout === 'none' ? 0 : sides.reduce((all, side) => all + parseFloat(side), 0))
    const room = { w: parent.w === 'hug' ? null : el.w / v.zoom - kept(css.paddingLeft, css.paddingRight), h: parent.h === 'hug' ? null : el.h / v.zoom - kept(css.paddingTop, css.paddingBottom) }
    return { ...place, x, y, room }
  }
  /** What is drawn so far. */
  const drawing = (p: Press, { tool, place, from, start, outside, dots, look }: NonNullable<Press['fresh']>, id = UNSAVED): Node => {
    if (tool === 'text') return blank(id, from)
    if (byHand(tool)) {
      const first = dots[0]!
      const there = dots.map((dot) => { const by = around({ x: dot.x - first.x, y: dot.y - first.y }, ZERO, -outside); return { x: from.x + by.x, y: from.y + by.y, t: dot.t } })
      if (tool === 'around') return drawn('pencil', id, there, { color: AROUND, size: 2 / view.current.zoom }, view.current.zoom)
      return drawn(tool, id, there, usable(tool, look ?? LOOKS[tool], now.current.tree.tokens), view.current.zoom)
    }
    const by = around(went(p), ZERO, -outside)
    return draw(tool, id, (p.dragging && start) || from, p.dragging ? { x: from.x + by.x, y: from.y + by.y } : null, p.even, place.index !== undefined)
  }
  /** How large everything was before a group is resized or turned. */
  const sizes = useRef<Where>(where)
  /** What changes in a group with these properties, whose box was `box`. */
  const stretch = (fitting: Tree, id: string, box: Box, props: Partial<Box> & { rotation?: number }) => (Object.keys(props).length ? stretched(fitting, id, { ...box, ...props }, sizes.current) : [])
  /** What a drag has changed so far: a place in a row or column, or properties. */
  const result = (p: Press, { id, parent, layout, box, saved, handle, end, turned: start, crop, tip, fitting }: NonNullable<Press['drag']>, drawn?: { w: number; h: number }) => {
    const { shown } = now.current, { node } = shown.branches.get(id)!
    if (end) {
      const whole = upright(element(id)!, id), at = area(node, whole, now.current.shown.tokens), to = around(p.at, middle(whole), -whole.angle)
      return { props: { [end.painted]: aim(end.fill, end.which, [to.x - at.x, to.y - at.y], at.w, at.h) } }
    }
    if (crop) {
      const found = cropped(id)
      return { props: { picture: found ? panned(crop, found.photo, found.frame, around(distance(p), ZERO, -turn(shown, id))) : crop } }
    }
    if (tip) {
      const outside = parent ? turn(shown, parent) : 0, [left, right] = tips(box, node.type === 'line' ? p.drag!.angle : 0), by = around(went(p), ZERO, -outside)
      const [stays, goes] = tip === 1 ? [left, right] : [right, left]
      return { props: kept(shown.tokens, saved, between(stays, { x: Math.round(goes.x + by.x), y: Math.round(goes.y + by.y) }, box.h, tip, p.even)) }
    }
    if (start !== null) {
      const { x, y } = canvas.current!.getBoundingClientRect(), v = view.current, went = distance(p)
      // Where it was pressed, on the canvas as it is now.
      const from = { x: p.at.x - went.x * v.zoom, y: p.at.y - went.y * v.zoom }, rotation = turned(start, middle(upright(element(id)!, id)), from, p.at)
      const props = rotation === start ? {} : { rotation }
      return { props, all: fitting ? stretch(fitting, id, box, props) : undefined }
    }
    // What the frame decides stays where it is: there, a turned layer does not hold on to its other corner.
    if (handle) {
      const props = kept(shown.tokens, saved, resized(box, around(went(p), ZERO, -turn(shown, id)), handle, layout === 'none' ? node.rotation : 0, drawn))
      return { props, all: fitting ? stretch(fitting, id, box, props) : undefined }
    }
    const outside = parent ? turn(shown, parent) : 0
    if (layout === 'none' || !parent) return { props: moved(box, around(went(p), ZERO, -outside)) }
    const found = slot(parent, layout, p.at, [id])
    return { ...found, moves: gatheredInLine(parent, shown.branches.get(parent)!.children.map(({ node }) => node), [id], found.among) }
  }
  /** The layers as large as they are by now. */
  const grown = (p: Press, { tree, ids, where, box, handle }: NonNullable<Press['scale']>): Preview[] =>
    scaled(tree, ids, factor(box, handle, around(distance(p), ZERO, -box.angle), p.copy), anchor(box, p.copy ? null : handle), where)
  /** The layers that go to another place with this drag, or none when it changes something else, such as a size. */
  const carrying = ({ several, drag }: Press): string[] => (several ? several.all : drag && !drag.handle && !drag.end && !drag.crop && !drag.tip && drag.turned === null ? [drag.id] : [])
  /** The page whose name in the list is at a point of the window. */
  const pageAt = ({ x, y }: Point) => document.elementFromPoint(x, y)?.closest('[data-page]')?.getAttribute('data-page') ?? null
  /** Shows in the list which page takes what is dragged. */
  const aimAtPage = (id: string | null) => {
    for (const row of document.querySelectorAll('[data-page]')) row.toggleAttribute('data-target', row.getAttribute('data-page') === id)
  }
  /** Where the layers go that are dragged to another frame, or to another page. Null while they stay in their own, or where nothing can go. */
  const goal = (p: Press): (Goal & { line: ReturnType<typeof slot> | null }) | null => {
    const { shown } = now.current, ids = carrying(p)
    if (!p.carried || !ids.length || !ids.every((id) => p.carried!.has(id))) return null
    const page = pageAt(p.at)
    if (page) return page === shown.page ? null : { parent: page, page: true, line: null }
    const at = document.elementsFromPoint(p.at.x, p.at.y).find((el) => world.current!.contains(el) && idOf(el) && !ids.some((id) => element(id)?.contains(el)))
    if (!at && !canvas.current!.contains(document.elementFromPoint(p.at.x, p.at.y))) return null
    const home = frameOf(shown, p.several?.main ?? ids[0]!)
    const area = (id: string) => { const { w, h } = p.carried!.get(id) ?? where(id); return w * h }
    // Rounded, because two pages of the same size can be measured with a few thousandths between them.
    const parent = taker(shown, idOf(at), ids, home, (id) => Math.round(area(id)))
    // A copy also goes to the frame of the original, or the group if it is in an open one.
    if (parent === home) return p.copy ? spotIn(p, shown.parents.get(p.several?.main ?? ids[0]!) ?? null, []) : null
    return spotIn(p, parent, p.copy ? [] : ids)
  }
  /** Whether all that is dragged is free, so that no row or column decides where it goes. */
  const loose = (p: Press): boolean => { const ids = p.several?.all ?? (p.drag ? [p.drag.id] : []); return ids.length > 0 && ids.every((id) => now.current.shown.branches.get(id)?.node.free) }
  /** The place in a frame or on the canvas for what is dragged, not counting these layers. */
  const spotIn = (p: Press, parent: string | null, without: readonly string[]): Goal & { line: ReturnType<typeof slot> | null } => {
    const { shown } = now.current, node = parent ? shown.branches.get(parent)!.node : null
    const layout = node?.type === 'frame' && !loose(p) ? node.layout : 'none'
    if (!parent || layout === 'none') return { parent, line: null }
    const line = slot(parent, layout, p.at, without)
    return { parent, index: line.index, line }
  }
  /** The edges and middles in a frame or group, or on the canvas. A row or column decides itself where things are. */
  const sticksIn = (p: Press, parent: string | null, without: readonly string[]): Sticks => {
    const key = `${parent ?? ''} ${without.length}`
    if (p.there?.key === key) return p.there.sticks
    const { shown } = now.current, { node, children } = parent ? shown.branches.get(parent)! : { node: null, children: shown.roots }
    const frame = parent && node!.type === 'group' ? frameOf(shown, parent) : parent, flows = node?.type === 'frame' && node.layout !== 'none' && !loose(p), all = elements()
    const ids = flows ? [] : [...(frame ? [frame] : []), ...children.map(({ node }) => node.id).filter((id) => !without.includes(id))]
    p.there = { key, sticks: sticks(ids.flatMap((id) => (all.has(id) ? [onCanvas(boxOf(all.get(id)!))] : []))) }
    return p.there.sticks
  }
  /** What sticks of this drag. Before anything moves. */
  const holding = (p: Press): NonNullable<Press['held']> | null => {
    const { shown } = now.current, ids = carrying(p), { id, handle, tip } = p.drag ?? {}
    if (ids.length) return { box: bounds(ids.map((id) => ({ ...onCanvas(boxOf(element(id)!)), rotation: 0, middle: ZERO })))!, sides: ALL }
    if (id && tip) {
      const at = where(id)
      return { box: { ...tips(at, at.angle)[tip === 1 ? 1 : 0], w: 0, h: 0 }, sides: ALL }
    }
    return id && handle && turn(shown, id) % 360 === 0 ? { box: onCanvas(boxOf(element(id)!)), sides: { x: [handle.x < 0, handle.x > 0], y: [handle.y < 0, handle.y > 0] } } : null
  }
  /** Lets what is dragged stick to what is near it in this frame, and shows to what. */
  const stick = (p: Press, parent: string | null, without: readonly string[], { box, sides }: NonNullable<Press['held']>, by = distance(p)) => {
    const near = REACH / view.current.zoom
    // Whoever goes straight to the side does not want it to go up a bit.
    const found = pulled(box, by, sides, sticksIn(p, parent, without), { x: Math.round(by.x) ? near : 0, y: Math.round(by.y) ? near : 0 })
    p.pull = found.by
    guide(found.lines)
  }
  const unstick = (p: Press) => { p.pull = ZERO; guide([]) }
  /** The same for what is drawn: first where it begins, then where it ends. */
  const stickFresh = (p: Press, fresh: NonNullable<Press['fresh']>) => {
    if (byHand(fresh.tool)) return
    const { place: { parent }, outside, from } = fresh
    if (p.loose || outside % 360) return unstick(p)
    const box = canvas.current!.getBoundingClientRect(), at = { x: (p.from.x - box.x - p.view.x) / p.view.zoom, y: (p.from.y - box.y - p.view.y) / p.view.zoom, w: 0, h: 0 }
    if (!fresh.start) {
      const near = REACH / view.current.zoom, { by } = pulled(at, ZERO, ALL, sticksIn(p, parent, []), { x: near, y: near })
      fresh.start = { x: from.x + by.x, y: from.y + by.y }
    }
    // The end is counted from where it was pressed. With Shift it is not where the pointer is.
    if (p.even) unstick(p)
    else stick(p, parent, [], { box: at, sides: ALL })
  }
  /** Shows with what something is level. */
  const guide = (lines: Box[]) => {
    const v = view.current
    for (const [i, el] of ([...guides.current!.children] as HTMLElement[]).entries()) {
      const at = lines[i]
      el.hidden = !at
      if (at) Object.assign(el.style, { left: `${Math.round(at.x * v.zoom + v.x)}px`, top: `${Math.round(at.y * v.zoom + v.y)}px`, width: `${Math.max(1, at.w * v.zoom)}px`, height: `${Math.max(1, at.h * v.zoom)}px` })
    }
  }
  /** Shows copies of the layers under the pointer while they are over another frame. In their own they could be cut off, and a row would close behind them. */
  const carry = (p: Press) => {
    const { shown } = now.current, box = carrier.current!, by = went(p)
    if (!box.childElementCount) {
      canvas.current!.dataset.carrying = ''
      for (const id of inOrder(shown, [...p.carried!.keys()])) {
        const el = element(id)!, { x, y, w, h, angle } = p.carried!.get(id)!, copy = el.cloneNode(true) as HTMLElement, holder = document.createElement('div')
        // Nothing may find the copy in place of the layer.
        for (const one of [copy, ...copy.querySelectorAll('[data-id]')]) one.removeAttribute('data-id')
        Object.assign(holder.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, rotate: `${angle}deg` })
        const { width, height } = getComputedStyle(el)
        Object.assign(copy.style, { position: 'absolute', left: '0', top: '0', flex: 'none', rotate: '', width, height })
        copy.removeAttribute('data-dragged')
        holder.append(copy)
        box.append(holder)
        if (!p.copy) el.setAttribute(layoutAround(shown, id) === 'none' ? 'data-away' : 'data-dragged', '')
      }
    }
    box.style.transform = `translate(${Math.round(by.x)}px, ${Math.round(by.y)}px)`
  }
  /** Takes the copies away again. */
  const settle = () => {
    carrier.current?.replaceChildren()
    canvas.current?.removeAttribute('data-carrying')
    for (const el of world.current?.querySelectorAll('[data-away]') ?? []) el.removeAttribute('data-away')
  }
  const aimAt = (id: string | null) => { if (hint.current!.dataset.for !== (id ?? '')) { hint.current!.dataset.for = id ?? ''; place() } }
  /** The same for several layers. */
  const shifted = (p: Press, { flow, free }: NonNullable<Press['several']>) => {
    const { shown } = now.current, by = went(p)
    if (!flow) {
      const went = together(free.map(({ x, y, parent }) => ({ x, y, degrees: parent ? turn(shown, parent) : 0 })), by)
      return { props: free.map(({ id }, i) => ({ id, props: went[i]! })).filter(({ props }) => Object.keys(props).length) }
    }
    const { parent, layout, ids } = flow, found = slot(parent, layout, p.at, ids)
    return { ...found, moves: gatheredInLine(parent, shown.branches.get(parent)!.children.map(({ node }) => node), ids, found.among) }
  }
  /** What the box selects that is drawn, and where it is in the window. */
  const swept = (p: Press, before: readonly string[]) => {
    const { shown } = now.current, { zoom } = view.current, went = distance(p), all = elements()
    // From where it was pressed, on the canvas as it is now.
    const from = { x: p.at.x - went.x * zoom, y: p.at.y - went.y * zoom }
    const box = { x: Math.min(from.x, p.at.x), y: Math.min(from.y, p.at.y), w: Math.abs(from.x - p.at.x), h: Math.abs(from.y - p.at.y) }
    const ids = touched(shown, box, (id) => boxOf(all.get(id)!))
    return { box, ids: p.more ? joined(shown, before, ids) : ids }
  }
  /** What a drag has changed so far. Properties are drawn at once, so that the layer and the pointer are in the same picture. */
  const follow = (p: Press, dragged: NonNullable<Press['drag']>) => {
    const { id, handle, layout } = dragged, found = result(p, dragged)
    const draw = (preview: Preview | Preview[]) => flushSync(() => { now.current.select([id]); now.current.setPreview(preview) })
    if (!found.props) return found
    draw(found.all ?? { id, props: found.props })
    if (!handle || found.all || layout !== 'none' || !now.current.shown.branches.get(id)!.node.rotation) return found
    // How large a turned layer is by now decides where it has to be for its other corner to stay.
    const { width, height } = getComputedStyle(element(id)!), again = result(p, dragged, { w: parseFloat(width), h: parseFloat(height) })
    if (!again.props || JSON.stringify(again.props) === JSON.stringify(found.props)) return found
    draw({ id, props: again.props })
    return again
  }
  /** Ends the press, whatever came of it. The preview stays for whoever saves it. */
  const release = () => {
    const p = press.current
    press.current = null
    line.current!.hidden = sweeping.current!.hidden = true
    guide([])
    if (p?.carried) { aimAt(null); aimAtPage(null) }
    canvas.current!.removeAttribute('data-dragging')
    for (const el of world.current!.querySelectorAll('[data-dragged]')) el.removeAttribute('data-dragged')
    if (p && canvas.current!.hasPointerCapture(p.pointer)) canvas.current!.releasePointerCapture(p.pointer)
  }
  const cancel = () => {
    const { dragging, drag, sweep } = press.current ?? {}
    if (dragging && sweep) now.current.select(sweep)
    else if (dragging) now.current.setPreview(drag?.crop ? { id: drag.id, props: { picture: drag.crop } } : null)
    release()
    settle()
  }
  const drag = () => {
    const p = press.current
    if (p?.fresh) {
      if (p.fresh.tool === 'text' || !(p.dragging ||= far(p.from, p.at))) return
      stickFresh(p, p.fresh)
      const { place } = p.fresh, props = drawing(p, p.fresh)
      return flushSync(() => now.current.setPreview({ id: UNSAVED, props, place }))
    }
    if (!p || !(p.sweep || p.several || p.drag || p.scale) || !(p.dragging ||= far(p.from, p.at))) return
    if (p.scale) {
      const { scale } = p
      canvas.current!.dataset.dragging = ''
      return flushSync(() => now.current.setPreview(grown(p, scale)))
    }
    const { x, y } = canvas.current!.getBoundingClientRect()
    if (p.sweep) {
      const { box, ids } = swept(p, p.sweep)
      sweeping.current!.hidden = false
      Object.assign(sweeping.current!.style, { left: `${box.x - x}px`, top: `${box.y - y}px`, width: `${box.w}px`, height: `${box.h}px` })
      return now.current.select(ids)
    }
    canvas.current!.dataset.dragging = ''
    // Before anything moves.
    const going = p.carried ? [] : carrying(p)
    if (going.length) p.carried = new Map(going.map((id) => [id, where(id)]))
    const to = goal(p), ids = carrying(p)
    if (p.held === undefined) p.held = holding(p)
    if (!p.held || p.loose || to?.page || (p.drag?.tip && p.even)) unstick(p)
    else stick(p, to ? to.parent : now.current.shown.parents.get(p.several?.main ?? p.drag!.id) ?? null, !ids.length ? [p.drag!.id] : p.copy ? [] : ids, p.held)
    aimAt(to?.page ? null : to?.parent ?? null)
    aimAtPage(to?.page ? to.parent : null)
    if (p.copy && !to && going.length + (p.carried?.size ?? 0)) return uncopied()
    // They stay where they are, because on the other page they are at the same place.
    if (to?.page) {
      settle()
      line.current!.hidden = true
      flushSync(() => { now.current.select([...p.carried!.keys()]); now.current.setPreview(null) })
      for (const id of p.carried!.keys()) element(id)?.setAttribute('data-dragged', '')
      return
    }
    if (to) {
      // Back where they were, because the copies are what moves now.
      if (!carrier.current!.childElementCount) flushSync(() => { now.current.select([...p.carried!.keys()]); now.current.setPreview(null) })
      carry(p)
      return mark(to.line)
    }
    if (carrier.current!.childElementCount) settle()
    line.current!.hidden = true
    const { several } = p, dragged = several ? several.flow?.ids ?? [] : [p.drag!.id], found = several ? shifted(p, several) : follow(p, p.drag!)
    if (several) flushSync(() => { now.current.select(several.all); if (found.props) now.current.setPreview(found.props as Preview[]) })
    if (found.props) return
    if (!several) now.current.select(dragged)
    for (const id of dragged) element(id)?.setAttribute('data-dragged', '')
    mark(found.moves.length ? found : null)
  }
  /** Shows the layers where they are, with nothing under the pointer. */
  const uncopied = () => {
    settle()
    line.current!.hidden = true
    for (const el of world.current!.querySelectorAll('[data-dragged]')) el.removeAttribute('data-dragged')
    flushSync(() => now.current.setPreview(null))
  }
  /** Starts or stops copying during a drag. */
  const copying = (p: Press, copy: boolean) => {
    if (p.copy === copy) return
    p.copy = copy
    if (p.dragging && carrying(p).length) uncopied()
  }
  /** Shows the line where a layer lands in a row or column. */
  const mark = (found: { line: Box; outside: number } | null) => {
    const box = line.current!
    box.hidden = !found
    if (!found) return
    const { line: at, outside } = found, { x, y } = canvas.current!.getBoundingClientRect()
    Object.assign(box.style, { left: `${at.x - x - 1}px`, top: `${at.y - y - 1}px`, width: `${at.w + 2}px`, height: `${at.h + 2}px`, rotate: `${outside}deg` })
  }
  // However many events arrive, the canvas and what is dragged move once per frame.
  const soon = useCallback(() => {
    frame.current ||= requestAnimationFrame(() => { frame.current = 0; place(); drag() })
  }, [place])
  const slow = useMemo(() => isSlow(tree), [tree]), still = useRef<ReturnType<typeof setTimeout>>(undefined)
  const move = useCallback((next: Lens) => {
    view.current = next
    spots.set(now.current.tree.page, next)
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

  const dotOf = (e: { clientX: number; clientY: number; timeStamp: number }): Dot => ({ ...onCanvas({ x: e.clientX, y: e.clientY, w: 0, h: 0 }), t: e.timeStamp })
  /** Space is down, and a drag that moves the canvas. */
  const hand = useRef(false), pan = useRef<{ pointer: number; /** Of the button, in `buttons`. */ bit: number; /** Where the pointer was last. */ at: Point } | null>(null)
  const letGo = () => {
    if (pan.current && canvas.current!.hasPointerCapture(pan.current.pointer)) canvas.current!.releasePointerCapture(pan.current.pointer)
    pan.current = null
    canvas.current!.removeAttribute('data-panning')
  }
  const down = (e: PointerEvent) => {
    if (pan.current || press.current) return
    if (e.button === 1 || (e.button === 0 && hand.current)) {
      pan.current = { pointer: e.pointerId, bit: e.button === 1 ? 4 : 1, at: { x: e.clientX, y: e.clientY } }
      canvas.current!.dataset.panning = ''
      return canvas.current!.setPointerCapture(e.pointerId)
    }
    // What is under a ruler cannot be seen.
    if (e.button !== 0 || (e.target as Element).closest('.rulers')) return
    settle()
    const { shown } = now.current
    const target = e.target as Element, under = picks(tool) ? meant(shown, idOf(target), selection) : idOf(target), grip = target.closest('[data-handle]')?.getAttribute('data-handle')
    const which = target.getAttribute('data-end'), tip = target.getAttribute('data-tip'), turning = target.closest('[data-turn]') !== null, held = turning || (grip ?? which ?? tip)
    // A color that is still being typed belongs to the gradient that is dragged.
    if (which) leaveField()
    const start: Press = { pointer: e.pointerId, from: { x: e.clientX, y: e.clientY }, at: { x: e.clientX, y: e.clientY }, view: view.current, under, drag: null, several: null, carried: null, scale: null, sweep: null, more: e.shiftKey, fresh: null, dragging: false, even: e.shiftKey, copy: e.altKey, loose: e.ctrlKey, pull: ZERO }
    if (tool === 'scale' && grip) {
      const ids = outermost(shown, selection), before = new Map([...elements().keys()].map((id) => [id, where(id)])), one = selected && onCanvas(upright(element(selected)!, selected))
      const [x, y] = grip.split(' ').map(Number), box = one ? { ...one, angle: turn(shown, selected) } : { ...jointly(ids.map((id) => before.get(id)!))!, angle: 0 }
      press.current = { ...start, scale: { tree: shown, ids, where: (id) => before.get(id)!, box, handle: { x, y } as Handle } }
      return canvas.current!.setPointerCapture(e.pointerId)
    }
    if (!picks(tool)) {
      const frame = tool === 'around' ? null : holder(shown, under), { place, at } = placeAt(frame, start.from)
      press.current = { ...start,
        fresh: { tool, place, from: at, start: null, outside: frame ? turn(shown, frame) : 0, dots: byHand(tool) ? [dotOf(e)] : [], look: now.current.look, on: tool === 'around' ? photographed() : null },
        // There a press draws at once.
        dragging: byHand(tool) }
      if (isPen(tool)) props.select([])
      if (byHand(tool)) soon()
      return canvas.current!.setPointerCapture(e.pointerId)
    }
    if (!held && !cropping) {
      const holder = selection.find((id) => element(id)?.contains(target))
      if (!holder && isEmpty(shown, under, selection)) {
        press.current = { ...start, sweep: selection }
        return canvas.current!.setPointerCapture(e.pointerId)
      }
      // One that Shift adds goes along at once.
      const all = holder ? [...selection] : e.shiftKey ? toggled(shown, selection, under!) : [], main = holder ?? under!
      if (all.length > 1) {
        const parent = tree.parents.get(main) ?? null, layout = layoutAround(tree, main)
        press.current = { ...start, several: {
          all, main,
          flow: parent && layout !== 'none' ? { parent, layout, ids: all.filter((id) => tree.parents.get(id) === parent && layoutAround(tree, id) !== 'none') } : null,
          free: all.filter((id) => layoutAround(tree, id) === 'none').map((id) => { const { x, y } = shown.branches.get(id)!.node; return { id, parent: tree.parents.get(id) ?? null, x, y } }),
        } }
        return canvas.current!.setPointerCapture(e.pointerId)
      }
    }
    // Inside the selected layer, that one is meant. It may be hidden under what is in it.
    const inside = selected && element(selected)?.contains(target), id = held || inside ? selected : under
    const crop = cropping && inside && !held ? cropped(cropping)?.picture ?? null : null
    const node = id ? shown.branches.get(id)?.node : undefined, el = id && node ? element(id) : null
    let dragged: Press['drag'] = null, fit: Box | null = null
    if (id && node && el) {
      const r = upright(el, id), { zoom } = view.current, [x, y] = (grip ?? '0 0').split(' ').map(Number)
      let base: Tree | null = null
      if ((grip || turning) && node.type === 'group') {
        const before = new Map(Array.from(el.querySelectorAll<HTMLElement>('[data-id]'), ({ dataset }) => [dataset.id!, where(dataset.id!)]))
        sizes.current = (one) => before.get(one)!
        // As if its box had been right from the start.
        base = snug(shown, id, where)
        const { x, y, w, h } = base.branches.get(id)!.node as GroupNode
        fit = { x, y, w, h }
      }
      const box = fit ?? {
        x: node.x, y: node.y,
        // Rounded, because a zoomed box has a few thousandths too much.
        w: typeof node.w === 'number' ? node.w : Math.round(r.w / zoom * 100) / 100,
        h: 'h' in node && typeof node.h === 'number' ? node.h : Math.round(r.h / zoom * 100) / 100,
      }
      dragged = { id, parent: tree.parents.get(id) ?? null, layout: layoutAround(tree, id), box, saved: shown.branches.get(id)!.saved, handle: grip ? { x, y } as Handle : null,
        end: which && painted ? { which: Number(which) as 0 | 1, painted, fill: gradientOf(node, painted)! } : null, turned: turning ? node.rotation : null, crop, tip: tip ? Number(tip) as -1 | 1 : null, angle: node.rotation, fitting: turning && base === shown ? null : base }
    }
    press.current = { ...start, under: held ? selected : under, drag: dragged, more: e.shiftKey && !held }
    canvas.current!.setPointerCapture(e.pointerId)
  }
  /** The selected photo, as it is saved. */
  const photographed = (): Seen | null => {
    const { selected, tree } = now.current, { node } = tree.branches.get(selected ?? '') ?? {}
    return selected && node?.type === 'frame' && node.picture && element(selected) ? { id: selected, picture: node.picture, at: where(selected) } : null
  }
  /** Puts what the hand went around in front of what is in the frame of the selected photo, which was `on` when that began. */
  const bring = (dots: Dot[], on: Seen | null) => {
    const { selected, tree } = now.current, found = selected && cropped(selected), { node } = tree.branches.get(selected ?? '') ?? {}, saved = node?.type === 'frame' && node.picture
    now.current.setPreview(null)
    if (!found || !saved) return now.current.fail('Select a photo first, then draw around the part of it that should be in front.')
    if (on && !isSame(on, photographed())) return now.current.fail('This photo was changed while you drew around it. Draw around it once more.')
    const at = where(selected), front = traced(found.picture, found.photo, found.frame, dots.map((dot) => { const { x, y } = around(dot, middle(at), -at.angle); return { x: x - at.x, y: y - at.y } }), view.current.zoom)
    if (!front) return now.current.fail('Draw once around the part of the photo that should be in front.')
    void now.current.change(selected, { picture: { ...saved, front } })
  }
  const go = (e: PointerEvent) => {
    if (pan.current?.pointer === e.pointerId) {
      const { bit, at } = pan.current, { x, y, zoom } = view.current
      if (!(e.buttons & bit)) return letGo()
      pan.current.at = { x: e.clientX, y: e.clientY }
      // From where the canvas is by now, because the wheel and the keys can move and zoom it meanwhile.
      return move({ zoom, x: x + e.clientX - at.x, y: y + e.clientY - at.y })
    }
    const p = press.current
    if (p?.pointer !== e.pointerId) return
    // The button was let go where nobody could tell, such as in another window.
    if (!e.buttons) return cancel()
    p.at = { x: e.clientX, y: e.clientY }
    p.even = e.shiftKey
    p.loose = e.ctrlKey
    copying(p, e.altKey)
    if (p.fresh && byHand(p.fresh.tool)) {
      // The mouse can report more often than the window hears it.
      const all = e.nativeEvent.getCoalescedEvents?.() ?? []
      p.fresh.dots.push(...(all.length ? all : [e]).map(dotOf))
    }
    soon()
  }
  const up = (e: PointerEvent) => {
    if (pan.current?.pointer === e.pointerId) return letGo()
    const p = press.current
    if (p?.pointer !== e.pointerId || e.button !== 0) return
    p.at = { x: e.clientX, y: e.clientY }
    p.even = e.shiftKey
    p.loose = e.ctrlKey
    copying(p, e.altKey)
    if (p.fresh) {
      const { fresh } = p
      p.dragging ||= far(p.from, p.at)
      if (p.dragging && fresh.tool !== 'text') stickFresh(p, fresh)
      // Its id is only chosen now, because an agent can take one while something is drawn.
      const { tool, place } = fresh
      if (tool === 'around') {
        release()
        props.done()
        return bring(fresh.dots, fresh.on)
      }
      const node = drawing(p, fresh, tool === 'text' ? UNSAVED : freeId(taken(now.current.shown), tool))
      release()
      // For the next line. It is not selected, or its frame would be in the way.
      if (isPen(tool)) return void props.create({ node, place }, false)
      props.done()
      if (tool !== 'text') return void props.create({ node, place })
      if (!p.under || tree.branches.get(p.under)?.node.type !== 'text') return compose({ node, place })
      // On a text, that one is meant.
      pick([p.under])
      return write(p.under)
    }
    if (p.scale) {
      const changes = p.dragging || far(p.from, p.at) ? grown(p, p.scale) : []
      release()
      return void props.changeAll(changes)
    }
    if (!p.dragging && !far(p.from, p.at)) {
      release()
      if (p.drag?.crop) return
      if (!p.more) return pick(p.under ? [p.under] : [])
      // Someone who misses a layer in a page does not mean the page.
      const { shown } = now.current
      if (p.under && !(p.sweep && p.sweep.some((id) => element(p.under!)?.contains(element(id))))) pick(toggled(shown, selection, p.under))
      return
    }
    if (p.sweep) {
      const { ids } = swept(p, p.sweep)
      release()
      return pick(ids)
    }
    // As the pointer is now, which can be further than the last picture.
    drag()
    const to = goal(p), copies = p.copy && carrying(p).length > 0
    if (copies && !to) return cancel()
    if (to) {
      const { line: _, ...place } = to, ids = [...p.carried!.keys()]
      if (copies) {
        const at: Where = (id) => p.carried!.get(id) ?? where(id), { shown } = now.current, made = landed(shown, clipOf(shown, ids, at, ''), place, to.page ? ZERO : went(p), at)
        release()
        return void props.drop(made.ops).then((worked) => { if (worked && !to.page) now.current.pick(made.ids) }).finally(settle)
      }
      const ops = dropped(now.current.shown, ids, place, to.page ? ZERO : went(p), (id) => p.carried!.get(id) ?? where(id))
      release()
      pick(ids)
      // The copies stay until the layers are there, or nothing would be seen for a moment.
      return void props.drop(ops).finally(settle)
    }
    if (p.several) {
      const found = shifted(p, p.several)
      release()
      pick(p.several.all)
      if (found.props) void props.changeAll(found.props)
      else if (found.moves.length) props.reorder(found.moves)
      return
    }
    const found = p.drag && (p.drag.handle || p.drag.crop ? follow : result)(p, p.drag)
    release()
    if (!p.drag || !found) return
    const { id } = p.drag
    // It is saved once the cropping ends.
    if (p.drag.crop) return
    pick([id])
    if (found.all) void props.changeAll(found.all)
    else if (found.props) void props.change(id, found.props)
    else if (found.moves.length) props.reorder(found.moves)
  }
  useEffect(() => {
    // Before the editor hears it, which would clear the selection.
    const escape = (e: KeyboardEvent) => {
      const changing = (e.ctrlKey || e.metaKey) && ['g', 'd', 'x', 'v'].includes(e.key.toLowerCase())
      if (!press.current || !(changing || ['Escape', 'Delete', 'Backspace'].includes(e.key) || e.key.startsWith('Arrow'))) return
      e.stopPropagation()
      if (changing) e.preventDefault()
      // A layer is not deleted, grouped, copied or moved with the keys while it is dragged.
      if (e.key === 'Escape') cancel()
    }
    // Also while the pointer rests.
    const shift = (e: KeyboardEvent) => {
      if (!press.current || !['Shift', 'Alt', 'Control'].includes(e.key)) return
      if (e.key === 'Alt') copying(press.current, e.type === 'keydown')
      else press.current[e.key === 'Shift' ? 'even' : 'loose'] = e.type === 'keydown'
      soon()
    }
    addEventListener('keydown', escape, true)
    addEventListener('keydown', shift)
    addEventListener('keyup', shift)
    return () => { removeEventListener('keydown', escape, true); removeEventListener('keydown', shift); removeEventListener('keyup', shift) }
  }, [soon])
  useEffect(() => {
    const p = press.current, home = p?.fresh?.place.parent
    if (home && !tree.branches.has(home)) {
      cancel()
      return now.current.fail('The frame you were drawing in was deleted.')
    }
    if (p?.several) {
      const { all, flow, free } = p.several
      const same = all.every((id) => tree.branches.has(id)) && free.every(({ id, parent }) => tree.parents.get(id) === parent && layoutAround(tree, id) === 'none')
        && (!flow || flow.ids.every((id) => tree.parents.get(id) === flow.parent && layoutAround(tree, id) === flow.layout))
      if (same) return
      const { dragging } = p
      cancel()
      if (dragging) now.current.fail('A layer was deleted or moved while you were dragging it.')
    }
    if (p?.scale && p.scale.tree !== tree) {
      if (alike(p.scale.tree, tree, p.scale.ids, p.scale.where)) return
      const { dragging } = p
      cancel()
      if (dragging) now.current.fail('A layer was changed, added, deleted or moved while you were scaling it.')
    }
    if (!p?.drag) return
    const { id, parent, layout, fitting } = p.drag, whole = !fitting || sameLayers(fitting, tree, id)
    if (whole && tree.branches.has(id) && (tree.parents.get(id) ?? null) === parent && layoutAround(tree, id) === layout) return
    const { dragging } = p
    cancel()
    if (dragging) now.current.fail(whole ? 'This layer was deleted or moved while you were dragging it.' : 'A layer in this group was added, deleted or moved while you were resizing it.')
  }, [tree])

  const [editing, setEditing] = useState<TextEdit | null>(null)
  /** What was typed but could not be saved. */
  const [refused, setRefused] = useState<{ id: string; text: string; fresh?: New }[]>([])
  const write = (id: string, typed: string | null = null) => setEditing({
    id, typed, writing: now.current.writing(id),
    done: (text) => {
      setEditing(null)
      if (text === null) return
      void now.current.change(id, { text }).then((worked) => {
        setRefused((old) => [...old.filter((r) => r.id !== id), ...(worked ? [] : [{ id, text }])])
      })
    },
  })
  /** What the user is in the middle of, and would lose if the canvas went away now. */
  const busy = useRef<() => string | null>(() => null)
  useLayoutEffect(() => {
    busy.current = () => {
      if (press.current?.dragging) return 'dragging'
      if (cropping) return 'cropping a picture'
      const node = tree.branches.get(editing?.id ?? '')?.node, was = node?.type === 'text' ? node.text : ''
      return refused.length || (editing?.typed ?? was) !== was ? 'editing a text' : null
    }
  })
  // It goes with its page, which an agent can delete, and undo can open another one. A field that the user leaves is saved before that.
  useEffect(() => () => {
    const doing = busy.current()
    if (press.current?.carried) aimAtPage(null)
    press.current = null
    if (doing) now.current.lost(`Another page was opened while you were ${doing}, so that was not saved.`)
  }, [])
  /** Lets the user type a new text, which is in the design once there are words in it. */
  const compose = (fresh: New, typed: string | null = null) => {
    const { node, place } = fresh, { id } = node
    now.current.select([])
    now.current.setPreview({ id, props: node, place })
    setEditing({
      id, fresh, typed, writing: now.current.writing(id),
      done: (text) => {
        setEditing(null)
        if (!text?.trim()) return now.current.setPreview(null)
        const own = { id: freeId(taken(now.current.shown), 'text'), name: words(text), text }
        void now.current.create({ node: { ...node, ...own } as Node, place }).then((worked) => {
          if (!worked) setRefused((old) => [...old, { id, text, fresh }])
        })
      },
    })
  }
  // It is not thrown away, but opens again once no other text is being edited.
  useEffect(() => {
    const [first, ...rest] = refused
    if (editing || !first) return
    setRefused(rest)
    if (first.fresh) compose(first.fresh, first.text)
    else if (tree.branches.has(first.id)) write(first.id, first.text)
  }, [refused, editing, tree])
  const open = (e: MouseEvent) => {
    // Two quick dots with a pencil or brush are no double-click.
    if (!picks(tool) || hand.current) return
    // The press has just tried to save this one. It could not be, so it is open again.
    if (typeof editing?.typed === 'string') return
    // Not the target of the event, which is the canvas itself while it has the pointer.
    const at = document.elementFromPoint(e.clientX, e.clientY), knob = at?.closest(KNOBS), id = knob ? selected : idOf(at)
    // In a group it goes one level in.
    if (id && !knob && tree.branches.get(selected ?? '')?.node.type === 'group') return pick([meant(tree, id, selection, true)!])
    if (id && tree.branches.get(id)?.node.type === 'text') write(id)
    else if (id && !cropping && cropped(id)) { pick([id]); setCropping(id) }
  }
  const crop = (id: string, save: boolean) => {
    const picture = cropped(id)?.picture, { node } = now.current.tree.branches.get(id) ?? {}, saved = node?.type === 'frame' && node.picture
    // The button can still be down, and nobody would save what is dragged after this.
    if (press.current?.drag?.crop) release()
    setCropping(null)
    if (save && picture && saved) void now.current.change(id, { picture: cut(saved, picture) })
    else now.current.setPreview(null)
  }
  useEffect(() => {
    if (!cropping) return
    const file = ({ branches }: Tree) => { const node = branches.get(cropping)?.node; return node?.type === 'frame' ? node.picture?.file : undefined }
    const saved = file(tree)
    // What is drawn can still have the picture from before.
    if (saved && saved === file(now.current.shown)) return
    if (press.current?.drag?.crop) release()
    setCropping(null)
    now.current.setPreview(null)
    now.current.fail('This picture was changed or removed while you were cropping it.')
  }, [tree, cropping])
  useEffect(() => {
    // A new one is not in the design, but the frame around it has to be.
    const needed = editing?.fresh ? editing.fresh.place.parent : editing?.id
    if (!needed || tree.branches.has(needed)) return
    setEditing(null)
    if (editing?.fresh) now.current.setPreview(null)
    now.current.fail('This layer was deleted while you were editing it.')
  }, [tree, editing])

  /** Shows all of these boxes next to the rulers. */
  const fit = useCallback((boxes: readonly Box[], most?: number): Lens | null => {
    const b = canvas.current!.getBoundingClientRect(), edge = now.current.rulers ? RULER : 0, there = fitting(boxes, { w: b.width - edge, h: b.height - edge }, most)
    return there && { ...there, x: there.x + edge, y: there.y + edge }
  }, [])
  useImperativeHandle(ref, () => ({
    zoom: (to) => {
      const { shown, selection } = now.current, b = canvas.current!.getBoundingClientRect()
      const boxesOf = (ids: readonly string[]) => ids.flatMap((id) => { const el = element(id); return el ? [onCanvas(boxOf(el))] : [] })
      if (to === 'all' || to === 'selection') {
        const there = fit(boxesOf(to === 'all' ? shown.roots.map(({ node }) => node.id) : selection))
        return there && move(there)
      }
      const v = view.current, zoom = to === 'full' ? 1 : typeof to === 'number' ? to : nextSize(v.zoom, to)
      // Around what is selected, if the user can see it.
      const box = bounds(boxesOf(selection).map((one) => ({ ...one, rotation: 0, middle: ZERO }))), at = box && { x: middle(box).x * v.zoom + v.x, y: middle(box).y * v.zoom + v.y }
      move(zoomedTo(v, zoom, at && at.x > 0 && at.y > 0 && at.x < b.width && at.y < b.height ? at : { x: b.width / 2, y: (b.height - TOOLS) / 2 }))
    },
    hand: (on) => {
      // Not in the middle of a drag.
      hand.current = on && !press.current
      canvas.current!.toggleAttribute('data-hand', hand.current)
    },
    point: (id) => { hint.current!.dataset.for = id && now.current.shown.branches.has(id) ? id : ''; place() },
    // These only read what is current, so an old one does as well.
    spot, where,
    frames: () => {
      const { x, y, zoom } = view.current, b = canvas.current!.getBoundingClientRect()
      return now.current.shown.roots.map(({ node: { id } }) => boxOf(element(id)!)).map((r) => ({ x: (r.x - b.x - x) / zoom, y: (r.y - b.y - y) / zoom, w: r.w / zoom, h: r.h / zoom }))
    },
    show: (id) => {
      const el = element(id)
      if (!el) return
      const r = boxOf(el), b = canvas.current!.getBoundingClientRect(), v = view.current, bottom = b.bottom - TOOLS, edge = now.current.rulers ? RULER : 0
      if (r.x >= b.left + edge && r.y >= b.top + edge && r.x + r.w <= b.right && r.y + r.h <= bottom) return
      const box = { x: (r.x - b.x - v.x) / v.zoom, y: (r.y - b.y - v.y) / v.zoom, w: r.w / v.zoom, h: r.h / v.zoom }
      move(fit([box], v.zoom)!)
    },
  }), [move, place, fit])
  useLayoutEffect(place, [place, selection, painted, shown, editing, tool, rulers])
  useEffect(() => {
    const el = canvas.current!
    // Added by hand because React's wheel listener cannot stop the page from zooming.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = view.current, { cropping } = now.current
      if (cropping && !e.ctrlKey && !e.metaKey && element(cropping)?.contains(e.target as Element)) return zoomPicture(cropping, (zoom) => zoom * Math.exp(-e.deltaY * 0.002), { x: e.clientX, y: e.clientY })
      if (!e.ctrlKey && !e.metaKey) return move({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })
      const box = el.getBoundingClientRect()
      move(zoomedTo(v, v.zoom * Math.exp(-e.deltaY * 0.002), { x: e.clientX - box.left, y: e.clientY - box.top }))
    }
    // The outline is placed by hand, so it also has to follow the window's size and late fonts.
    const resized = new ResizeObserver(place)
    resized.observe(el)
    document.fonts.addEventListener('loadingdone', place)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      resized.disconnect()
      document.fonts.removeEventListener('loadingdone', place)
      el.removeEventListener('wheel', wheel)
    }
  }, [move, place])

  // In a row or column the frame decides where a layer starts.
  const aiming = !editing && gradientOf(shown.branches.get(selected ?? '')?.node, painted)
  const photo = cropping ? shown.branches.get(cropping)?.node : undefined, plain = !editing && !aiming && !cropping
  const free = !!selected && layoutAround(tree, selected) === 'none'
  // Its ends also turn it. Where a frame lays it out, only its length can be dragged.
  const lined = shown.branches.get(selected ?? '')?.node.type === 'line', scaling = tool === 'scale'
  const handles = HANDLES.filter(([x, y]) => (lined ? (scaling && free ? !y : !free && x === 1 && !y) : free || (x >= 0 && y >= 0)))
  return (
    <main ref={canvas} onPointerDown={down} onPointerMove={go} onPointerUp={up} onPointerCancel={() => (pan.current ? letGo() : cancel())} onDoubleClick={open} onInput={place}
      data-cropping={cropping ? '' : undefined} data-tool={picks(tool) ? undefined : tool}
      // The bar keeps the focus while its picture is dragged.
      // So does a text that is typed in while the middle button moves the canvas.
      onMouseDown={(e) => { if (e.button === 1 || (cropping && element(cropping)?.contains(document.elementFromPoint(e.clientX, e.clientY)))) e.preventDefault() }}>
      {!tree.roots.length && <p className="empty">This {tree.pages.length > 1 ? 'page' : 'design'} is empty. Choose Frame at the bottom and drag to draw a screen, or pick a ready one next to it.</p>}
      <div ref={world} className="world"><Editing value={editing}><World tree={shown} /></Editing><div ref={carrier} className="carrier" /></div>
      <div ref={outline} className="outline" data-for={selected ?? ''} data-line={lined || undefined} hidden>
        {plain && lined && free && !scaling && [-1, 1].map((end) => <i key={end} data-tip={end} title="Drag to change the length and the angle" />)}
        {plain && handles.map(([x, y]) => <i key={`${x} ${y}`} data-handle={`${x} ${y}`} />)}
        {plain && !lined && <i data-turn title="Turn" />}
      </div>
      {aiming && <div ref={aimed} className="aim"><b /><i data-end="0" style={{ background: css(shown.tokens, aiming.stops[0]!.color) }} /><i data-end="1" style={{ background: css(shown.tokens, aiming.stops.at(-1)!.color) }} /></div>}
      {tool === 'scale' && plain && selection.length > 1 && <div ref={joint} className="outline" hidden>{HANDLES.map(([x, y]) => <i key={`${x} ${y}`} data-handle={`${x} ${y}`} />)}</div>}
      <div ref={others} className="others">{selection.length > 1 && selection.map((id) => <div key={id} className="hint" data-for={id} hidden />)}</div>
      <div ref={sweeping} className="sweep" hidden />
      <div ref={guides} className="guides"><i hidden /><i hidden /></div>
      <div ref={hint} className="hint" hidden />
      <div ref={line} className="drop" hidden />
      {rulers && <div className="rulers" aria-hidden="true"><canvas ref={across} /><canvas ref={along} /><i /></div>}
      {cropping && photo?.type === 'frame' && photo.picture && <CropBar key={cropping} picture={photo.picture} zoom={(next) => zoomPicture(cropping, () => next)} done={(save) => crop(cropping, save)} />}
      {!cropping && children}
    </main>
  )
}
