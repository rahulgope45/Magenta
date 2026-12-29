import { around, type Box, type Point } from './drag.ts'
import type { Op } from './generated/Op.ts'
import type { Update } from './generated/Update.ts'
import { applied, inOrder, layoutAround, layoutOf, type Branch, type Preview, type Tree } from './tree.ts'
import { kept, type Node } from './node.ts'

/** The groups and frames around a layer, from the inside out. */
function* outside(tree: Tree, id: string | null): Generator<string> {
  for (let at = tree.parents.get(id ?? ''); at; at = tree.parents.get(at)) yield at
}

/**
 * The layer that a press on another one means: the outermost group around it. A group with something in it that
 * is selected was opened before, and so is a selected one itself for a double-click, which goes `deeper`.
 */
export function meant(tree: Tree, id: string | null, selection: readonly string[], deeper = false): string | null {
  if (!id) return null
  const opened = new Set(selection.flatMap((at) => [...outside(tree, at), ...(deeper ? [at] : [])]))
  const closed = [id, ...outside(tree, id)].filter((at) => tree.branches.get(at)?.node.type === 'group' && !opened.has(at))
  return closed.at(-1) ?? id
}

/** Where a layer in a group is before it is turned, and what it is turned around. */
export type Part = Box & { rotation: number; middle: Point }

/** The upright box around all of them, or null for none. */
export function bounds(parts: Part[]): Box | null {
  if (!parts.length) return null
  const corners = parts.flatMap(({ x, y, w, h, rotation, middle }) => [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([x, y]) => around({ x: x!, y: y! }, middle, rotation)))
  const xs = corners.map(({ x }) => x), ys = corners.map(({ y }) => y), x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** How large a group is, from its own corner to the far edge of what is in it, or null when it is empty. */
export function reach(parts: Part[]): { w: number; h: number } | null {
  const box = bounds(parts)
  return box && { w: Math.max(0, box.x + box.w), h: Math.max(0, box.y + box.h) }
}

/** Where a layer is on the canvas, as if it was upright, and how far it is turned with all that is around it. */
export type Where = (id: string) => Box & { angle: number }

const ZERO = { x: 0, y: 0 }
const hundredth = (n: number) => Math.round(n * 100) / 100 + 0
export const middle = ({ x, y, w, h }: Box): Point => ({ x: x + w / 2, y: y + h / 2 })
/** Rounded, because what is measured has a few thousandths too much. */
const rounded = ({ x, y, w, h }: Box): Box => ({ x: hundredth(x), y: hundredth(y), w: hundredth(w), h: hundredth(h) })
/** What a layer needs in another frame, or on the canvas, to stay where it is. */
export function moved(where: Where, id: string, parent: string | null): Box & { rotation: number } {
  const at = where(id), home = parent ? where(parent) : { x: 0, y: 0, w: 0, h: 0, angle: 0 }, { x, y } = around(middle(at), middle(home), -home.angle)
  // From -179 to 180.
  const turn = hundredth(at.angle - home.angle), rotation = 180 - (((180 - turn) % 360) + 360) % 360
  return { x: x - at.w / 2 - home.x, y: y - at.h / 2 - home.y, w: at.w, h: at.h, rotation: hundredth(rotation) }
}
const fills = (node: Node) => node.w === 'fill' || ('h' in node && node.h === 'fill')
/** The size of a layer in numbers, where it filled what was around it. */
const numbers = (node: Node, { w, h }: { w: number; h: number }) => ({ ...(node.w === 'fill' && { w: hundredth(w) }), ...('h' in node && node.h === 'fill' && { h: hundredth(h) }) })
/**
 * Gives a layer these properties, also when it seems to have them: a change that is seen already can still be on its way.
 * In a group nothing fills what is around it.
 */
export const changed = (node: Node, { x, y, w, h, rotation }: Box & { rotation: number }): Update & { op: 'update' } => ({
  op: 'update', id: node.id,
  props: { x: hundredth(x), y: hundredth(y), rotation, ...numbers(node, { w, h }) },
})

/** What a layer of a row or column needs to stay where it is and as large as it is, once it is free. */
export function unbound(tree: Tree, id: string, where: Where): object {
  const { rotation: _, ...place } = changed(tree.branches.get(id)!.node, moved(where, id, tree.parents.get(id) ?? null)).props
  return place
}

/**
 * Puts layers in a new group, in the frame and at the place of the front one. In a row or column that is the front one of
 * those in the layout, so that a card with its badge stays in it. Only free layers make a free group.
 */
export function grouped(tree: Tree, ids: readonly string[], id: string, where: Where): Op[] {
  const order = inOrder(tree, ids), front = order.at(-1)
  if (!front) return []
  const parent = tree.parents.get(front) ?? null, list = parent ? tree.branches.get(parent)!.children : tree.roots
  const inLine = order.findLast((one) => (tree.parents.get(one) ?? null) === parent && layoutAround(tree, one) !== 'none'), free = !inLine && layoutOf(tree, front) !== 'none'
  const at = order.map((one) => ({ id: one, ...moved(where, one, parent) })), { x, y, w, h } = rounded(bounds(at.map((one) => ({ ...one, middle: middle(one) })))!)
  const node: Node = { type: 'group', id, name: id.slice(0, 1).toUpperCase() + id.slice(1).replaceAll('-', ' '), x, y, w, h, opacity: 1, blur: 0, blend: 'normal', rotation: 0, free, intended: [], children: [] }
  return [
    { op: 'create', parent, index: list.findIndex((branch) => branch.node.id === (inLine ?? front)) + 1, node },
    ...at.flatMap((one, index): Op[] => [{ op: 'move', id: one.id, parent: id, index }, changed(tree.branches.get(one.id)!.node, { ...one, x: one.x - x, y: one.y - y })]),
  ]
}

/** What was in a free group is free without it too, or the row or column would move it. */
const alike = (op: ReturnType<typeof changed>, child: Node, group: Node) => (group.free && !child.free ? { ...op, props: { ...op.props, free: true } } : op)

/** Takes groups apart. Also gives what is selected then: what was in them, and the other layers. */
export function ungrouped(tree: Tree, ids: readonly string[], where: Where): { ops: Op[]; ids: string[] } {
  const ops: Op[] = []
  let now = tree
  const left = ids.flatMap((id) => {
    const { node, children } = tree.branches.get(id)!
    if (node.type !== 'group') return [id]
    const parent = tree.parents.get(id) ?? null, list = parent ? now.branches.get(parent)!.children : now.roots, place = list.findIndex((branch) => branch.node.id === id)
    const own = children.flatMap(({ node: child }, i): Op[] => [
      { op: 'move', id: child.id, parent, index: place + i }, alike(changed(child, moved(where, child.id, parent)), child, node),
      // As much of the look of the group as each of them can have.
      ...(node.opacity !== 1 ? [{ op: 'update' as const, id: child.id, props: { opacity: hundredth(child.opacity * node.opacity) } }] : []),
    ])
    own.push({ op: 'delete', id })
    ops.push(...own)
    now = applied(now, own)
    return children.map((child) => child.node.id)
  })
  return { ops, ids: left }
}

/** How large a layer is. The box of a group can be fitted already, while the window still has the old one. */
const sizeOf = (node: Node, where: Where): { w: number; h: number } => {
  const { w } = node, h = 'h' in node ? node.h : undefined
  return typeof w === 'number' && typeof h === 'number' ? { w, h } : where(node.id)
}

/** Whether a group has the same layers in both, also in the groups in it. */
export function sameLayers(one: Tree, other: Tree, id: string): boolean {
  const list = (tree: Tree) => tree.branches.get(id)?.children.map(({ node }) => node.id) ?? [], [a, b] = [list(one), list(other)]
  return a.length === b.length && a.every((child, i) => child === b[i] && (one.branches.get(child)!.node.type !== 'group' || sameLayers(one, other, child)))
}

/** The layers that operations change, and what they put something in. */
function named(ops: readonly Op[]): { ids: string[]; homes: string[] } {
  const ids = ops.flatMap((op) => (op.op === 'create' ? [op.node.id] : 'id' in op ? [op.id] : []))
  return { ids, homes: ops.flatMap((op) => ((op.op === 'create' || op.op === 'move') && op.parent ? [op.parent] : [])) }
}

/** Whether these operations change something in a group, at any depth, or a group itself. */
export const affects = (tree: Tree, ops: readonly Op[]): boolean => Object.values(named(ops)).flat().some((id) => [id, ...outside(tree, id)].some((at) => tree.branches.get(at)?.node.type === 'group'))

/** Gives a group another box, and stretches what is in it. Its own box has to fit: see `snug`. The size of letters, corners and strokes stays the same. */
export function stretched(tree: Tree, id: string, to: Partial<Box> & { rotation?: number }, where: Where): Preview[] {
  const { node, children } = tree.branches.get(id)!
  if (node.type !== 'group' || !Object.keys(to).length) return []
  const across = (to.w ?? node.w) / (node.w || 1), down = (to.h ?? node.h) / (node.h || 1)
  return [{ id, props: to }, ...children.flatMap(({ node: child, saved }): Preview[] => {
    const angle = child.rotation * Math.PI / 180, [cos, sin] = [Math.cos(angle), Math.sin(angle)], size = sizeOf(child, where)
    // Along its own sides, which can be turned.
    const w = size.w * Math.hypot(cos * across, sin * down), h = size.h * Math.hypot(sin * across, cos * down)
    // What is as large as its content stays so, except for a picture made of lines.
    const grows = (side: unknown) => typeof side === 'number' || side === 'fill' || child.type === 'vector', tall = 'h' in child ? child.h : null
    const next = { w: grows(child.w) ? hundredth(w) : size.w, h: grows(tall) ? hundredth(h) : size.h }
    const props = {
      x: hundredth((child.x + size.w / 2) * across - next.w / 2), y: hundredth((child.y + size.h / 2) * down - next.h / 2),
      // One that fills the group follows by itself.
      ...(grows(child.w) && child.w !== 'fill' && { w: next.w }), ...(grows(tall) && tall !== 'fill' && { h: next.h }),
      ...(child.type === 'line' && child.rotation && { rotation: hundredth(Math.atan2(sin * down, cos * across) * 180 / Math.PI) }),
    }
    return child.type === 'group' ? stretched(tree, child.id, props, where) : [{ id: child.id, props: kept(tree.tokens, saved, props) }]
  })]
}

/** Less than this, in pixels, is only the rounding. */
const CLOSE = 0.02

/** The operations, and those that make the groups around what they change fit again. Nothing moves on the canvas. `where` has to measure what is drawn after them. */
export function fitted(tree: Tree, ops: Op[], where: Where): Op[] {
  if (!affects(tree, ops)) return ops
  const { ids, homes } = named(ops), next = applied(tree, ops), groups = new Set<string>(), add = (id: string) => groupsIn(next, id).forEach((one) => groups.add(one))
  for (const id of [...ids, ...homes, ...ids.flatMap((id) => [...outside(tree, id)])]) for (const at of [id, ...outside(next, id)]) if (next.branches.get(at)?.node.type === 'group') add(at)
  return [...ops, ...refit(next, groups, where)]
}

/** The design as it is with a box that fits for a group and those in it. The groups around it stay as they are, and so does its place in them. */
export function snug(tree: Tree, id: string, where: Where): Tree {
  const ops = refit(tree, new Set(groupsIn(tree, id)), where)
  return ops.length ? applied(tree, ops) : tree
}

/** A group with those in it, which can also be off and count for it. */
const groupsIn = (tree: Tree, id: string): string[] => [id, ...tree.branches.get(id)!.children.flatMap(({ node }) => (node.type === 'group' ? groupsIn(tree, node.id) : []))]

/** Makes these groups fit, and leaves everything where it is on the canvas. */
function refit(next: Tree, groups: ReadonlySet<string>, where: Where): Op[] {
  const now = new Map<string, Box>()
  const placeOf = (node: Node): Box => {
    const { w, h } = sizeOf(node, where)
    return now.get(node.id) ?? { x: node.x, y: node.y, w, h }
  }
  // From the inside out.
  const depth = (id: string) => [...outside(next, id)].length
  const more: Op[] = []
  for (const id of [...groups].sort((a, b) => depth(b) - depth(a))) {
    const { node, children } = next.branches.get(id)!, old = placeOf(node)
    // What fills the group would grow with it, and the group with that.
    for (const { node: child } of children) if (fills(child)) now.set(child.id, placeOf(child))
    const box = bounds(children.map(({ node: child }) => { const at = placeOf(child); return { ...at, rotation: child.rotation, middle: middle(at) } }))
    if (!box || Math.max(...[box.x, box.y, box.w - old.w, box.h - old.h].map(Math.abs)) < CLOSE) continue
    const { x, y, w, h } = rounded(box)
    for (const { node: child } of children) { const at = placeOf(child); now.set(child.id, { ...at, x: hundredth(at.x - x), y: hundredth(at.y - y) }) }
    // It turns around its middle, which is another one now.
    const from = middle({ ...old, x: 0, y: 0 }), off = around({ x: x + w / 2 - from.x, y: y + h / 2 - from.y }, ZERO, node.rotation)
    now.set(id, { x: hundredth(old.x + from.x + off.x - w / 2), y: hundredth(old.y + from.y + off.y - h / 2), w, h })
  }
  for (const [id, at] of now) {
    const { node } = next.branches.get(id)!, all = { ...(layoutAround(next, id) === 'none' && { x: at.x, y: at.y }), ...(groups.has(id) ? { w: at.w, h: at.h } : fills(node) && numbers(node, at)) }
    const other = Object.entries(all).filter(([key, value]) => (node as unknown as Record<string, unknown>)[key] !== value)
    if (other.length) more.push({ op: 'update', id, props: Object.fromEntries(other) })
  }
  return more
}
