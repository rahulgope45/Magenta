import type { Place } from './draw.ts'
import type { Layout } from './generated/Layout.ts'
import type { Doc } from './generated/Doc.ts'
import type { Op } from './generated/Op.ts'
import { head } from './arrow.ts'
import { DEFAULTS } from './generated/defaults.ts'
import type { PageName } from './pages.ts'
import { resolve, type Styles, type Tokens } from './token.ts'
import { PLACE, placed, type Node, type Saved } from './node.ts'

/** A node with the nodes inside it. The same object for as long as nothing in it changes. */
export type Branch = { node: Node; /** As the design has it, with tokens for its place and size. Everything else is the same. */ saved: Saved; children: Branch[]; text: string }
/** One page of a design. */
export type Tree = {
  /** The page that this is. */
  page: string
  /** All pages of the design, in the order of the list. */
  pages: readonly PageName[]
  /** Every id in the design as it was saved, also on other pages. */
  taken: ReadonlySet<string>
  /** What is at the top level, back to front. */
  roots: Branch[]; tokens: Tokens
  styles: Styles
  branches: Map<string, Branch>
  /** The frame each node is in, or null at the top level. */
  parents: Map<string, string | null>
}

/** Whether two nodes have the same place and size. A token can have changed. */
const level = (one: Node, other: Node) => PLACE.every((key) => (one as Partial<Record<string, unknown>>)[key] === (other as Partial<Record<string, unknown>>)[key])
const keep = (next: Branch[], old: Branch[] | undefined) =>
  old && old.length === next.length && old.every((branch, i) => branch === next[i]) ? old : next

/**
 * Turns a page of a document into a tree, and keeps every part of the old tree that did not change. Here the tokens of a place
 * and a size become numbers.
 * React skips what is the same object, so only what changed is drawn again. Without a page it is the first one.
 */
export function grow(doc: Doc, old?: Tree, page?: string): Tree {
  const own = doc.pages.find(({ id }) => id === page) ?? doc.pages[0]!
  const branches = new Map<string, Branch>(), parents = new Map<string, string | null>()
  const branch = (id: string, parent: string | null): Branch => {
    parents.set(id, parent)
    const saved = doc.nodes[id]!, node = placed(doc.tokens, saved), before = old?.branches.get(id), text = JSON.stringify(saved)
    const children = keep('children' in node ? node.children.map((child) => branch(child, id)) : [], before?.children)
    const now = before && before.text === text && before.children === children && level(before.node, node) ? before : { node, saved, children, text }
    branches.set(id, now)
    return now
  }
  const roots = keep(own.roots.map((id) => branch(id, null)), old?.roots)
  const same = <T,>(next: T, before: T | undefined) => (JSON.stringify(next) === JSON.stringify(before) ? before! : next)
  return {
    page: own.id, pages: same(doc.pages.map(({ id, name }) => ({ id, name })), old?.pages), taken: new Set([...Object.keys(doc.nodes), ...doc.pages.map(({ id }) => id)]),
    roots, tokens: same(doc.tokens, old?.tokens), styles: same(doc.textStyles, old?.styles), branches, parents,
  }
}

/** The ids that a new layer cannot have. */
export const ids = (tree: Tree) => ({ has: (id: string) => tree.taken.has(id) || tree.branches.has(id) })

/** A tree with other nodes on the same page. */
const regrown = (tree: Tree, roots: string[], nodes: Record<string, Saved>, old?: Tree): Tree => {
  const { page, pages, taken } = tree
  return { ...grow({ version: 14, name: '', tokens: tree.tokens, textStyles: tree.styles, pages: [{ id: page, name: '', roots }], nodes }, old), pages, taken }
}

/** One node with other properties, before they are saved. With a `place` it is a new one, and these are all it has. */
export type Preview = { id: string; props: Record<string, unknown>; place?: Place }

/** A layer with all that are in it, from the outside in. */
export const layersIn = (tree: Tree, id: string): string[] => [...(tree.branches.has(id) ? [id] : []), ...(tree.branches.get(id)?.children.flatMap(({ node }) => layersIn(tree, node.id)) ?? [])]

/** The tree with these nodes changed. Only their branches and the ones around them are new objects. */
export function overlay(tree: Tree, preview: Preview | readonly Preview[] | null): Tree {
  const wanted = [preview ?? []].flat().filter(({ id, place }) => place || tree.branches.has(id))
  if (!wanted.length) return tree
  const branches = new Map(tree.branches)
  return wanted.reduce((now, { id, props, place }) => {
    const old = now.branches.get(id)
    if (!old) return added(now, branches, id, props as Saved, place!)
    // Rust checks what is saved. A preview only has what the window itself made up.
    const saved = { ...old.saved, ...props } as Saved
    return replaced(now, branches, old, { ...old, saved, node: placed(tree.tokens, saved) })
  }, tree)
}

/** What a layer can be without. The others have a default, or are always given. */
const OPTIONAL = new Set(['fill', 'stroke', 'picture', 'style'])
/** A node with other properties, as Rust will have it: null stands for the default, and so does what a new node leaves out. */
function settled(node: Saved, props: object = {}): Saved {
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
  return next as unknown as Saved
}

/** The tree as it will be after these operations, to know before that what else has to change with them. Rust does them for real. */
export function applied(tree: Tree, ops: readonly Op[]): Tree {
  const names = (list: Branch[]) => list.map(({ node }) => node.id), roots = names(tree.roots)
  const nodes = new Map([...tree.branches].map(([id, { saved, children }]) => [id, 'children' in saved ? { ...saved, children: names(children) } : saved]))
  // On another page, nothing of it is seen here.
  const listOf = (parent: string | null | undefined): string[] => { const node = parent ? nodes.get(parent) : null; return node && 'children' in node ? node.children : parent && parent !== tree.page ? [] : roots }
  const holder = (id: string) => [roots, ...[...nodes.values()].map((node) => ('children' in node ? node.children : []))].find((list) => list.includes(id))
  const leave = (id: string) => { const list = holder(id); list?.splice(list.indexOf(id), 1) }
  const join = (id: string, parent: string | null | undefined, index: number | undefined) => { const list = listOf(parent); list.splice(index ?? list.length, 0, id) }
  for (const op of ops) {
    if (op.op === 'create') { const node = settled(op.node); nodes.set(node.id, node.type === 'frame' || node.type === 'group' ? { ...node, children: [] } : node); join(op.node.id, op.parent, op.index) }
    else if (op.op === 'move') { leave(op.id); join(op.id, op.parent, op.index) }
    else if (op.op === 'delete') leave(op.id)
    else if (op.op === 'update') {
      const node = nodes.get(op.id)!, props = op.props as Record<string, unknown>
      // Without its style, a text keeps the look it had from there.
      const own = node.type === 'text' && node.style !== undefined && props.style === null ? tree.styles[node.style] : undefined
      nodes.set(op.id, settled({ ...node, ...own } as Saved, props))
    }
  }
  // As in Rust, a group goes with the last layer in it, and so does one around it that had only that group.
  const had = [...tree.branches.values()].filter(({ node, children }) => node.type === 'group' && children.length).map(({ node }) => node.id)
  const empty = (id: string) => { const node = nodes.get(id); return node?.type === 'group' && !node.children.length && holder(id) !== undefined }
  for (let gone = had.find(empty); gone; gone = had.find(empty)) leave(gone)
  return regrown(tree, roots, Object.fromEntries(nodes), tree)
}

/** The tree with the layers that are still being saved. What the design has already is drawn as it is there. */
export const withNew = (tree: Tree, made: Preview[]): Tree => made.reduce((all, one) => (ids(all).has(one.id) ? all : overlay(all, one)), tree)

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

function added(tree: Tree, branches: Tree['branches'], id: string, saved: Saved, { parent, index }: Place): Tree {
  const frame = parent === null ? null : branches.get(parent), branch: Branch = { node: placed(tree.tokens, saved), saved, children: [], text: '' }
  // An agent can delete it meanwhile.
  if (frame === undefined) return tree
  const list = (old: Branch[]) => old.toSpliced(index ?? old.length, 0, branch), parents = new Map(tree.parents).set(id, parent)
  branches.set(id, branch)
  if (!frame) return { ...tree, branches, parents, roots: list(tree.roots) }
  return replaced({ ...tree, parents }, branches, frame, { ...frame, children: list(frame.children) })
}

/** These layers from back to front, as they are painted. */
export function inOrder(tree: Tree, ids: readonly string[]): string[] {
  const wanted = new Set(ids), order: string[] = []
  const walk = (list: Branch[]) => { for (const { node, children } of list) { if (wanted.has(node.id)) order.push(node.id); walk(children) } }
  walk(tree.roots)
  return order
}

/** The layout of the frame a node is in. At the top level there is none. */
export const layoutOf = (tree: Tree, id: string): Layout => {
  const frame = tree.branches.get(tree.parents.get(id) ?? '')?.node
  return frame?.type === 'frame' ? frame.layout : 'none'
}
/** The layout that decides where a node is. There is none for a free one: it has its own place. */
export const layoutAround = (tree: Tree, id: string): Layout => (tree.branches.get(id)?.node.free ? 'none' : layoutOf(tree, id))

/** The place in a list for what comes to this place in the row or column, where only those that are not free count. */
export function placeAmong(list: readonly Node[], place: number): number {
  const inLine = list.flatMap(({ free }, i) => (free ? [] : [i]))
  // Behind the last one, and not on top of a free one that lies over all of them.
  return inLine[place] ?? (inLine.length ? inLine.at(-1)! + 1 : list.length)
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

/** Something on the left, top, right and bottom of a box. */
export type Sides = [left: number, top: number, right: number, bottom: number]

/** How far something goes beyond a box that is turned, for the upright box around it. It does not matter how large the box is. */
function turned([left, top, right, bottom]: Sides, angle: number): Sides {
  const [cos, sin] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)]
  // How much further it goes that way, which is given along the sides of the box.
  const that = (x: number, y: number) => (x > 0 ? x * right : -x * left) + (y > 0 ? y * bottom : -y * top)
  return [that(-cos, sin), that(-sin, -cos), that(cos, -sin), that(sin, cos)]
}

/**
 * How far a layer paints beyond its box: its shadows, the head of an arrow, and `ink`, which is what the window has seen
 * of its letters or its path. Not its blur. The box is the upright one around the layer when it is turned by `angle`,
 * and that is as far as it is on the canvas if nothing is said.
 */
export function beyond(tree: Tree, id: string, { angle = turn(tree, id), ink }: { angle?: number; ink?: Sides } = {}): Sides {
  const { node } = tree.branches.get(id)!, all: Sides[] = [[0, 0, 0, 0]]
  // A blur is as wide in every direction.
  if ('shadows' in node) for (const { x, y, blur, spread } of node.shadows) all.push(turned([spread - x, spread - y, spread + x, spread + y], angle).map((side) => side + blur) as Sides)
  if (node.type === 'line' && (node.start === 'arrow' || node.end === 'arrow')) {
    const thick = resolve(tree.tokens, node.strokeWidth) as number, over = (head(thick).h - thick) / 2
    all.push(turned([0, over, 0, over], angle))
  }
  if (ink) all.push(turned(ink, angle))
  return [0, 1, 2, 3].map((side) => Math.max(...all.map((sides) => sides[side]!))) as Sides
}

/** The design with only this layer and what is in it, at the start of the canvas. `size` is how large it is, because what it filled is gone. */
export function alone(tree: Tree, id: string, size: { w: number; h: number }): Tree {
  const { node } = tree.branches.get(id)!, nodes = Object.fromEntries([...tree.branches].map(([id, { node }]) => [id, node]))
  const filled = { ...(node.w === 'fill' && { w: size.w }), ...('h' in node && node.h === 'fill' && { h: size.h }) }
  return regrown(tree, [id], { ...nodes, [id]: { ...node, ...filled, x: 0, y: 0 } as Node })
}

/** Whether a layer mixes its colors, or a frame around it does. */
export const blends = (tree: Tree, id: string): boolean => [...outward(tree, id)].some((node) => (node.blend ?? 'normal') !== 'normal')
