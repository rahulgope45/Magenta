import type { Layout } from './generated/Layout.ts'
import type { Doc } from './generated/Doc.ts'
import type { Node } from './generated/Node.ts'
import type { Styles, Tokens } from './token.ts'

/** A node with the nodes inside it. The same object for as long as nothing in it changes. */
export type Branch = { node: Node; children: Branch[]; text: string }
export type Tree = { roots: Branch[]; tokens: Tokens; styles: Styles; branches: Map<string, Branch>; /** The frame each node is in, or null at the top level. */ parents: Map<string, string | null> }

const keep = (next: Branch[], old: Branch[] | undefined) =>
  old && old.length === next.length && old.every((branch, i) => branch === next[i]) ? old : next

/**
 * Turns a document into a tree, and keeps every part of the old tree that did not change.
 * React skips what is the same object, so only what changed is drawn again.
 */
export function grow(doc: Doc, old?: Tree): Tree {
  const branches = new Map<string, Branch>(), parents = new Map<string, string | null>()
  const branch = (id: string, parent: string | null): Branch => {
    parents.set(id, parent)
    const node = doc.nodes[id]!, before = old?.branches.get(id), text = JSON.stringify(node)
    const children = keep('children' in node ? node.children.map((child) => branch(child, id)) : [], before?.children)
    const now = before && before.text === text && before.children === children ? before : { node, children, text }
    branches.set(id, now)
    return now
  }
  const roots = keep(doc.roots.map((id) => branch(id, null)), old?.roots)
  const same = <T,>(next: T, before: T | undefined) => (JSON.stringify(next) === JSON.stringify(before) ? before! : next)
  return { roots, tokens: same(doc.tokens, old?.tokens), styles: same(doc.textStyles, old?.styles), branches, parents }
}

/** One node with other properties, before they are saved. */
export type Preview = { id: string; props: Record<string, unknown> }

/** The tree with one node changed. Only that branch and the ones around it are new objects. */
export function overlay(tree: Tree, preview: Preview | null): Tree {
  let old = preview ? tree.branches.get(preview.id) : undefined
  if (!preview || !old) return tree
  const branches = new Map(tree.branches)
  // Rust checks what is saved. A preview only has what the window itself made up.
  let now: Branch = { ...old, node: { ...old.node, ...preview.props } as Node }
  const swap = (list: Branch[]) => list.map((branch) => (branch === old ? now : branch))
  branches.set(preview.id, now)
  for (let id = tree.parents.get(preview.id); id; id = tree.parents.get(id)) {
    const frame = tree.branches.get(id)!, next = { ...frame, children: swap(frame.children) }
    branches.set(id, next)
    old = frame
    now = next
  }
  return { ...tree, branches, roots: swap(tree.roots) }
}

/** The layout of the frame a node is in. At the top level there is none. */
export const layoutAround = (tree: Tree, id: string): Layout => {
  const frame = tree.branches.get(tree.parents.get(id) ?? '')?.node
  return frame?.type === 'frame' ? frame.layout : 'none'
}

/** Whether it takes WebKit longer than a frame to draw this again, which it does for blurred layers and glass. */
export const isSlow = (tree: Tree): boolean => [...tree.branches.values()].some(({ node }) => node.blur > 0 || (node.type === 'frame' && node.glass > 0))

/** A layer and the frames around it, from the inside out. */
function* outward({ branches, parents }: Tree, id: string): Generator<Node> {
  for (let at: string | null | undefined = id; at; at = parents.get(at)) {
    const branch = branches.get(at)
    if (branch) yield branch.node
  }
}

/** How far a layer is turned with the frames around it, in degrees. */
export function turn(tree: Tree, id: string): number {
  let all = 0
  for (const node of outward(tree, id)) all += node.rotation ?? 0
  return all
}

/** How far a layer is blurred with the frames around it, in pixels. */
export function softness(tree: Tree, id: string): number {
  let all = 0
  for (const node of outward(tree, id)) all += node.blur ?? 0
  return all
}

/** Whether a layer mixes its colors, or a frame around it does. */
export const blends = (tree: Tree, id: string): boolean => [...outward(tree, id)].some((node) => (node.blend ?? 'normal') !== 'normal')
