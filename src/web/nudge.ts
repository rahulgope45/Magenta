import { together, type Point } from './drag.ts'
import type { Move } from './generated/Move.ts'
import { gathered, outermost } from './several.ts'
import { layoutAround, placeAmong, turn, type Preview, type Tree } from './tree.ts'

const KEYS: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }
/** How far a key goes with Shift. */
const FAR = 10

/** How far an arrow key moves something, or null for any other key. */
export function arrow({ key, shiftKey, ctrlKey, metaKey, altKey }: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>): Point | null {
  const by = Object.hasOwn(KEYS, key) && !ctrlKey && !metaKey && !altKey ? KEYS[key]! : null
  return by && shiftKey ? { x: by.x * FAR, y: by.y * FAR } : by
}

/** Moves the layers that can be anywhere. Those in a row or column stay in it. */
export function nudged(tree: Tree, ids: readonly string[], by: Point): Preview[] {
  const free = outermost(tree, ids).filter((id) => layoutAround(tree, id) === 'none')
  const went = together(free.map((id) => {
    const { x, y } = tree.branches.get(id)!.node, parent = tree.parents.get(id)
    return { x, y, degrees: parent ? turn(tree, parent) : 0 }
  }), by)
  return free.map((id, i) => ({ id, props: went[i]! })).filter(({ props }) => Object.keys(props).length)
}

/** Whether these are all in the same row or column, where the keys change the order. */
export function inLine(tree: Tree, ids: readonly string[]): boolean {
  const all = outermost(tree, ids), [first] = all
  return first !== undefined && all.every((id) => layoutAround(tree, id) !== 'none' && tree.parents.get(id) === tree.parents.get(first))
}

/** Moves layers of a row or column one place along it. Nothing when they are not all in the same one. */
export function stepped(tree: Tree, ids: readonly string[], { x, y }: Point): Move[] {
  const all = outermost(tree, ids), parent = tree.parents.get(all[0] ?? ''), layout = all[0] ? layoutAround(tree, all[0]) : 'none'
  const step = Math.sign(layout === 'row' ? x : y)
  if (!parent || layout === 'none' || !step || all.some((id) => tree.parents.get(id) !== parent || layoutAround(tree, id) === 'none')) return []
  const nodes = tree.branches.get(parent)!.children.map(({ node }) => node), dragged = new Set(all), list = nodes.filter(({ free }) => !free).map(({ id }) => id)
  // The place is counted without them, from the one that goes first.
  const edge = step > 0 ? list.findLastIndex((id) => dragged.has(id)) : list.findIndex((id) => dragged.has(id))
  const place = list.slice(0, edge).filter((id) => !dragged.has(id)).length + step
  return place < 0 || place > list.length - all.length ? [] : gathered(parent, nodes.map(({ id }) => id), all, placeAmong(nodes.filter(({ id }) => !dragged.has(id)), place))
}
