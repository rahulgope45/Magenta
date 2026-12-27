import type { Node } from './generated/Node.ts'
import type { Branch, Tree } from './tree.ts'

/** One line of the layer list. `open` is null for a layer with nothing in it. */
export type Line = { branch: Branch; depth: number; open: boolean | null }
export type Icon = 'frame' | 'group' | 'row' | 'column' | 'text' | 'vector' | 'rectangle' | 'ellipse' | 'line' | 'arrow'

/** What a layer is. For a frame, how it lays out what is in it. */
export const icon = (node: Node): Icon => {
  if (node.type === 'frame') return node.layout === 'none' ? 'frame' : node.layout
  if (node.type === 'shape') return node.kind
  if (node.type === 'line') return node.start === 'none' && node.end === 'none' ? 'line' : 'arrow'
  return node.type
}

/**
 * The lines to show, with only what is in the open frames.
 * Where layers can cover each other the front one comes first. A row or column is in reading order: nothing in it overlaps.
 */
export function rows(roots: Branch[], opened: ReadonlySet<string>): Line[] {
  const lines: Line[] = []
  const add = (list: Branch[], depth: number, reading: boolean) => {
    for (const branch of reading ? list : list.toReversed()) {
      const { node, children } = branch, open = children.length ? opened.has(node.id) : null
      lines.push({ branch, depth, open })
      if (open) add(children, depth + 1, node.type === 'frame' && node.layout !== 'none')
    }
  }
  add(roots, 0, false)
  return lines
}

/** The frames around a layer, from the inside out. */
export function around(tree: Tree, id: string): string[] {
  const frames: string[] = []
  for (let frame = tree.parents.get(id); frame; frame = tree.parents.get(frame)) frames.push(frame)
  return frames
}
