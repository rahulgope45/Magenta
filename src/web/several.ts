import type { Box } from './drag.ts'
import type { Move } from './generated/Move.ts'
import { around } from './layers.ts'
import type { Node } from './node.ts'
import type { Tree } from './tree.ts'

/** The selection with more layers in it. One that is in another of them, or around it, goes out for the later one. */
export function joined(tree: Tree, selection: readonly string[], more: readonly string[]): string[] {
  const added = new Set(more), outside = new Set(more.flatMap((id) => around(tree, id)))
  return [...selection.filter((id) => !added.has(id) && !outside.has(id) && !around(tree, id).some((frame) => added.has(frame))), ...added]
}

/** What Shift does to the selection. */
export const toggled = (tree: Tree, selection: readonly string[], id: string): string[] =>
  selection.includes(id) ? selection.filter((other) => other !== id) : joined(tree, selection, [id])

/** The layers that are still in the design, without those that are in another of them. */
export function outermost(tree: Tree, ids: readonly string[]): string[] {
  const all = new Set(ids)
  return ids.filter((id) => tree.branches.has(id) && !around(tree, id).some((frame) => all.has(frame)))
}

/** Whether a drag that starts there draws a box: next to all layers, or on the background of a page with something in it. */
export function isEmpty(tree: Tree, id: string | null, selection: readonly string[]): boolean {
  if (!id) return true
  const branch = tree.branches.get(id)
  return branch?.node.type === 'frame' && branch.children.length > 0 && tree.parents.get(id) === null && !selection.includes(id)
}

/** What a box selects: the layers that it touches. Of a page that is not all in it, what is in that page. */
export function touched(tree: Tree, { x, y, w, h }: Box, boxOf: (id: string) => Box): string[] {
  const touches = (b: Box) => b.x < x + w && b.x + b.w > x && b.y < y + h && b.y + b.h > y
  const covers = (b: Box) => b.x >= x && b.x + b.w <= x + w && b.y >= y && b.y + b.h <= y + h
  /** Without what the page cuts off, which nobody sees. */
  const within = (b: Box, page: Box): Box => { const [left, top] = [Math.max(b.x, page.x), Math.max(b.y, page.y)]; return { x: left, y: top, w: Math.min(b.x + b.w, page.x + page.w) - left, h: Math.min(b.y + b.h, page.y + page.h) - top } }
  return tree.roots.flatMap(({ node, children }) => {
    const page = boxOf(node.id)
    if (node.type !== 'frame' || !children.length || covers(page)) return touches(page) ? [node.id] : []
    return children.map((child) => child.node.id).filter((id) => {
      const box = node.clip ? within(boxOf(id), page) : boxOf(id)
      return box.w >= 0 && box.h >= 0 && touches(box)
    })
  })
}

/** The moves that put layers of a row or column next to each other, at a place that is counted without them. */
export function gathered(parent: string, list: readonly string[], dragged: readonly string[], index: number): (Move & { index: number })[] {
  const all = new Set(dragged), next = list.filter((id) => !all.has(id)).toSpliced(index, 0, ...list.filter((id) => all.has(id)))
  if (next.every((id, i) => id === list[i])) return []
  let now = [...list]
  return next.flatMap((id, i) => {
    if (!all.has(id)) return []
    // Behind the one it follows, because others that are dragged can still be at their old place.
    now = now.filter((other) => other !== id)
    const at = i ? now.indexOf(next[i - 1]!) + 1 : 0
    now.splice(at, 0, id)
    return [{ id, parent, index: at }]
  })
}

/**
 * The same for a place that is counted among those in the layout. The free layers next to it stay on the side of the
 * dragged ones that they were on, so that a badge stays over its card. The same order is no move.
 */
export function gatheredInLine(parent: string, list: readonly Node[], dragged: readonly string[], place: number): (Move & { index: number })[] {
  const all = new Set(dragged), rest = list.filter(({ id }) => !all.has(id)), order = (nodes: readonly Node[]) => nodes.flatMap(({ id, free }) => (free ? [] : [id]))
  const now = order(list), next = order(rest).toSpliced(place, 0, ...now.filter((id) => all.has(id)))
  if (next.every((id, i) => id === now[i])) return []
  const spots = rest.flatMap(({ free }, i) => (free ? [] : [i])), from = place ? spots[place - 1]! + 1 : 0
  const before = new Set(list.slice(0, list.findIndex(({ id }) => all.has(id)))), under = rest.slice(from, spots[place] ?? rest.length).filter((node) => before.has(node)).length
  return gathered(parent, list.map(({ id }) => id), dragged, from + under)
}
