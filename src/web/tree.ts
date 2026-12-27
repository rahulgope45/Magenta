import type { Place } from './draw.ts'
import type { Layout } from './generated/Layout.ts'
import type { Doc } from './generated/Doc.ts'
import type { Node } from './generated/Node.ts'
import type { Op } from './generated/Op.ts'
import { head } from './arrow.ts'
import { DEFAULTS } from './generated/defaults.ts'
import { resolve, type Styles, type Tokens } from './token.ts'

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

/** One node with other properties, before they are saved. With a `place` it is a new one, and these are all it has. */
export type Preview = { id: string; props: Record<string, unknown>; place?: Place }

/** The tree with these nodes changed. Only their branches and the ones around them are new objects. */
export function overlay(tree: Tree, preview: Preview | readonly Preview[] | null): Tree {
  const wanted = [preview ?? []].flat().filter(({ id, place }) => place || tree.branches.has(id))
  if (!wanted.length) return tree
  const branches = new Map(tree.branches)
  return wanted.reduce((now, { id, props, place }) => {
    const old = now.branches.get(id)
    if (!old) return added(now, branches, id, props as Node, place!)
    // Rust checks what is saved. A preview only has what the window itself made up.
    return replaced(now, branches, old, { ...old, node: { ...old.node, ...props } as Node })
  }, tree)
}

/** What a layer can be without. The others have a default, or are always given. */
const OPTIONAL = new Set(['fill', 'stroke', 'picture', 'style'])
/** A node with other properties, as Rust will have it: null stands for the default, and so does what a new node leaves out. */
function settled(node: Node, props: object = {}): Node {
  const next: Record<string, unknown> = { ...node, ...props }, usual: Record<string, unknown> = DEFAULTS[node.type]
  for (const [key, value] of Object.entries(props)) {
    if (value !== null) continue
    if (Object.hasOwn(usual, key)) next[key] = usual[key]
    else if (OPTIONAL.has(key)) delete next[key]
    // Rust refuses this one.
    else next[key] = (node as unknown as Record<string, unknown>)[key]
  }
  // The letters of a text with a style come from there.
  if (next.type !== 'text' || next.style === undefined) for (const [key, value] of Object.entries(usual)) next[key] ??= value
  return next as unknown as Node
}

/** The tree as it will be after these operations, to know before that what else has to change with them. Rust does them for real. */
export function applied(tree: Tree, ops: readonly Op[]): Tree {
  const names = (list: Branch[]) => list.map(({ node }) => node.id), roots = names(tree.roots)
  const nodes = new Map([...tree.branches].map(([id, { node, children }]) => [id, 'children' in node ? { ...node, children: names(children) } : node]))
  const listOf = (parent: string | null | undefined): string[] => { const node = parent ? nodes.get(parent) : null; return node && 'children' in node ? node.children : roots }
  const holder = (id: string) => [roots, ...[...nodes.values()].map((node) => ('children' in node ? node.children : []))].find((list) => list.includes(id))
  const leave = (id: string) => { const list = holder(id); list?.splice(list.indexOf(id), 1) }
  const join = (id: string, parent: string | null | undefined, index: number | undefined) => { const list = listOf(parent); list.splice(index ?? list.length, 0, id) }
  for (const op of ops) {
    if (op.op === 'create') { const node = settled(op.node); nodes.set(node.id, node.type === 'frame' || node.type === 'group' ? { ...node, children: [] } : node); join(op.node.id, op.parent, op.index) }
    else if (op.op === 'move') { leave(op.id); join(op.id, op.parent, op.index) }
    else if (op.op === 'delete') leave(op.id)
    else if (op.op === 'update') nodes.set(op.id, settled(nodes.get(op.id)!, op.props as object))
  }
  // As in Rust, a group goes with the last layer in it, and so does one around it that had only that group.
  const had = [...tree.branches.values()].filter(({ node, children }) => node.type === 'group' && children.length).map(({ node }) => node.id)
  const empty = (id: string) => { const node = nodes.get(id); return node?.type === 'group' && !node.children.length && holder(id) !== undefined }
  for (let gone = had.find(empty); gone; gone = had.find(empty)) leave(gone)
  return grow({ version: 8, name: '', tokens: tree.tokens, textStyles: tree.styles, roots, nodes: Object.fromEntries(nodes) } as Doc, tree)
}

/** The tree with the layers that are still being saved. What the design has already is drawn as it is there. */
export const withNew = (tree: Tree, made: Preview[]): Tree => made.reduce((all, one) => (all.branches.has(one.id) ? all : overlay(all, one)), tree)

/** Puts a branch in the place of an old one, and renews the frames around it. `branches` is a copy, which it changes. */
function replaced(tree: Tree, branches: Tree['branches'], old: Branch, now: Branch): Tree {
  const swap = (list: Branch[]) => list.map((branch) => (branch === old ? now : branch))
  branches.set(now.node.id, now)
  for (let id = tree.parents.get(now.node.id); id; id = tree.parents.get(id)) {
    const frame = tree.branches.get(id)!, next = { ...frame, children: swap(frame.children) }
    branches.set(id, next)
    old = frame
    now = next
  }
  return { ...tree, branches, roots: swap(tree.roots) }
}

function added(tree: Tree, branches: Tree['branches'], id: string, node: Node, { parent, index }: Place): Tree {
  const frame = parent === null ? null : branches.get(parent), branch: Branch = { node, children: [], text: '' }
  // An agent can delete it meanwhile.
  if (frame === undefined) return tree
  const list = (old: Branch[]) => old.toSpliced(index ?? old.length, 0, branch), parents = new Map(tree.parents).set(id, parent)
  branches.set(id, branch)
  if (!frame) return { ...tree, branches, parents, roots: list(tree.roots) }
  return replaced({ ...tree, parents }, branches, frame, { ...frame, children: list(frame.children) })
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

/** How far a layer paints beyond its box: its shadows, and the head of an arrow. Not its blur. */
export function beyond(tree: Tree, id: string): number {
  const { node } = tree.branches.get(id)!
  const shadows = 'shadows' in node ? node.shadows.map((s) => Math.max(Math.abs(s.x), Math.abs(s.y)) + s.blur + s.spread) : []
  const pointed = node.type === 'line' ? head(resolve(tree.tokens, node.strokeWidth) as number).h / 2 : 0
  return Math.max(0, pointed, ...shadows)
}

/** The design with only this layer and what is in it. `size` is how large it is, because what it filled is gone. */
export function alone(tree: Tree, id: string, size: { w: number; h: number }): Tree {
  const { node } = tree.branches.get(id)!, nodes = Object.fromEntries([...tree.branches].map(([id, { node }]) => [id, node]))
  const filled = { ...(node.w === 'fill' && { w: size.w }), ...('h' in node && node.h === 'fill' && { h: size.h }) }
  return grow({ version: 8, name: '', tokens: tree.tokens, textStyles: tree.styles, roots: [id], nodes: { ...nodes, [id]: { ...node, ...filled } } } as Doc)
}

/** Whether a layer mixes its colors, or a frame around it does. */
export const blends = (tree: Tree, id: string): boolean => [...outward(tree, id)].some((node) => (node.blend ?? 'normal') !== 'normal')
