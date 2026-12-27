import { around, type Box, type Point } from './drag.ts'
import type { Tree } from './tree.ts'

/** The groups and frames around a layer, from the inside out. */
function* outside(tree: Tree, id: string | null): Generator<string> {
  for (let at = tree.parents.get(id ?? ''); at; at = tree.parents.get(at)) yield at
}

/**
 * The layer that a press on another one means: the outermost group around it. A group that `selected` is in was opened
 * before, and so is `selected` itself for a double-click, which goes `deeper`.
 */
export function meant(tree: Tree, id: string | null, selected: string | null, deeper = false): string | null {
  if (!id) return null
  const opened = new Set(outside(tree, selected))
  if (deeper && selected) opened.add(selected)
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
