import type { Point } from './drag.ts'
import type { Op } from './generated/Op.ts'
import { changed, moved, type Where } from './group.ts'
import { isVeil, kept } from './node.ts'
import { inOrder, layoutAround, type Tree } from './tree.ts'

/** Where dragged layers go: a frame, the canvas for null, or another page. In a row or column there is also a place in the order, not counting them. */
export type Goal = { parent: string | null; index?: number; page?: boolean }

/** The frame that a layer is in, also when it is in groups there. Null on the canvas. */
export function under(tree: Tree, id: string): string | null {
  const parent = tree.parents.get(id) ?? null
  return parent && tree.branches.get(parent)?.node.type === 'group' ? under(tree, parent) : parent
}

/** An empty frame that covers all of the one it is in, such as a photo behind a title, or one that only lays grain over something. */
const isBackground = (tree: Tree, id: string): boolean => {
  const { node, children } = tree.branches.get(id)!, inPlace = !node.x && !node.y && !node.rotation
  return isVeil(node) || node.type === 'frame' && node.w === 'fill' && node.h === 'fill' && inPlace && !children.length && !!tree.parents.get(id) && layoutAround(tree, id) === 'none'
}

/** The frame for what is drawn over this layer. Not a background, which would hold something then and be none any more. */
export function holder(tree: Tree, id: string | null): string | null {
  const holds = !id || (tree.branches.get(id)?.node.type === 'frame' && !isBackground(tree, id))
  return holds ? id : holder(tree, tree.parents.get(id) ?? null)
}

/**
 * The frame that takes layers that are dragged to `id`, which is what is under the pointer. It has to be larger than each
 * of them, or a page would go into the one next to it, and a card into a button. `home` is the frame that they are in,
 * which keeps them, however large they are. A background leaves them to the frame that has it.
 */
export function taker(tree: Tree, id: string | null, dragged: readonly string[], home: string | null, area: (id: string) => number): string | null {
  const largest = Math.max(...dragged.map(area))
  for (let at = id; at; at = tree.parents.get(at) ?? null) if (tree.branches.get(at)?.node.type === 'frame' && (at === home || (area(at) > largest && !isBackground(tree, at)))) return at
  return null
}

/** Puts layers where they were dropped. `by` is how far they were dragged on the canvas, in whole pixels, so that nothing shifts between them. `where` measures them as they were before. */
export function dropped(tree: Tree, ids: readonly string[], { parent, index, page }: Goal, by: Point, where: Where): Op[] {
  const order = inOrder(tree, ids), all = new Set(order), went = { x: Math.round(by.x), y: Math.round(by.y) }
  const now: Where = (id) => { const at = where(id); return all.has(id) ? { ...at, x: at.x + went.x, y: at.y + went.y } : at }
  const list = page ? [] : (parent ? tree.branches.get(parent)!.children : tree.roots).map(({ node }) => node.id), rest = list.filter((id) => !all.has(id))
  const next = rest.toSpliced(index ?? rest.length, 0, ...order)
  let left = list
  return order.flatMap((id): Op[] => {
    // Behind the one it follows, because others that are dragged can still be at their old place.
    left = left.filter((other) => other !== id)
    const place = next.indexOf(id), at = place ? left.indexOf(next[place - 1]!) + 1 : 0
    left = left.toSpliced(at, 0, id)
    const { node, saved } = tree.branches.get(id)!, { op, id: same, props: { x, y, ...rest } } = changed(node, moved(now, id, page ? null : parent))
    // The row or column decides where it is, unless it is free.
    return [{ op: 'move', id, parent, ...(!page && { index: at }) }, { op, id: same, props: { ...((index === undefined || node.free) && kept(tree.tokens, saved, { x, y })), ...rest } }]
  })
}
