import type { Box, Point } from './drag.ts'
import { beside, freeId } from './draw.ts'
import type { Goal } from './drop.ts'
import type { Node } from './generated/Node.ts'
import type { Op } from './generated/Op.ts'
import { changed, moved, type Where } from './group.ts'
import { outermost } from './several.ts'
import { letters, resolve, type Styles, type Tokens } from './token.ts'
import { ids as taken, inOrder, type Tree } from './tree.ts'

/** A layer with what is in it. */
type Copied = { node: Node; children: Copied[] }
/** What is copied, with all that another design needs to draw it. It goes through the clipboard as text. */
export type Clip = {
  magenta: 1
  design: string
  layers: { branch: Copied; parent: string | null; /** Where it was on the canvas. */ at: ReturnType<Where> }[]
  tokens: Tokens
  styles: Styles
}

/** The kind of data that it is in the clipboard. */
export const KIND = 'application/x-magenta'
/** How far a copy is from what it lies on. */
const STEP = 10
/** What is not a value, so a "$" in it is only a letter. */
const WORDS = new Set(['id', 'name', 'type', 'text', 'path', 'file', 'style'])

const copied = ({ node, children }: Copied): Copied => ({ node, children: children.map(copied) })

export function clipOf(tree: Tree, ids: readonly string[], where: Where, design: string): Clip {
  const layers = inOrder(tree, outermost(tree, ids)).map((id) => ({ branch: copied(tree.branches.get(id)!), parent: tree.parents.get(id) ?? null, at: where(id) }))
  return { magenta: 1, design, layers, tokens: tree.tokens, styles: tree.styles }
}

/** What another Magenta has copied, or null for anything else. Rust checks the layers themselves. */
export function readClip(text: string): Clip | null {
  try {
    const clip = JSON.parse(text)
    return clip?.magenta === 1 && Array.isArray(clip.layers) && clip.layers.length && clip.tokens && clip.styles ? clip : null
  } catch {
    return null
  }
}

/** A layer as this design can have it. A token or style that is not here becomes what it stood for. */
function local(tree: Tree, { tokens, styles }: Clip, node: Node): Node {
  const plain = (value: unknown, key = ''): unknown => {
    if (WORDS.has(key)) return value
    if (Array.isArray(value)) return value.map((one) => plain(one))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, plain(one, key)]))
    if (typeof value !== 'string' || !value.startsWith('$')) return value
    // One of the same name can be a color here and a number there.
    const own = resolve(tokens, value)
    return own === undefined || typeof resolve(tree.tokens, value) === typeof own ? value : own
  }
  if (node.type !== 'text' || node.style === undefined || tree.styles[node.style]) return plain(node) as Node
  const { style: _, ...rest } = node
  return plain({ ...rest, ...letters(styles, node) }) as Node
}

/** Where a copy goes, and what is different there. */
type Place = { parent: string | null; index?: number; props: object }

/** Creates the layers at these places, with new ids. */
function made(tree: Tree, clip: Clip, places: Place[]): { ops: Op[]; ids: string[] } {
  const used = new Set<string>(), all = taken(tree), ops: Op[] = []
  const add = ({ node, children }: Copied, { parent, index, props }: Place): string => {
    // Its own if that is free, as after cutting. After "card-2" comes "card-3".
    const has = (one: string) => used.has(one) || all.has(one), id = has(node.id) ? freeId({ has }, node.id.replace(/-\d+$/, '') || node.id) : node.id
    used.add(id)
    ops.push({ op: 'create', parent, ...(index !== undefined && { index }), node: { ...local(tree, clip, node), ...props, id, ...('children' in node && { children: [] }) } as Node })
    for (const child of children) add(child, { parent: id, props: {} })
    return id
  }
  return { ids: clip.layers.map(({ branch }, i) => add(branch, places[i]!)), ops }
}

const listOf = (tree: Tree, parent: string | null) => (parent ? tree.branches.get(parent)!.children : tree.roots).map(({ node }) => node)
const flows = (tree: Tree, parent: string | null) => { const node = parent ? tree.branches.get(parent)!.node : null; return node?.type === 'frame' && node.layout !== 'none' }
const middle = ({ x, y, w, h }: Box): Point => ({ x: x + w / 2, y: y + h / 2 })
const around = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}
const over = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** What is selected, and what was pasted last: a copy does not go into itself. */
type Here = { design: string; selection: readonly string[]; recent: readonly string[] }

/** Puts copies in the design: in the frame that is selected, or else next to the originals. */
export function pasted(tree: Tree, clip: Clip, { design, selection, recent }: Here, where: Where): { ops: Op[]; ids: string[] } {
  const { layers } = clip, same = design === clip.design, own = new Set([...recent, ...(same ? layers.map(({ branch }) => branch.node.id) : [])])
  const [into = ''] = selection.length === 1 ? selection : [], target = tree.branches.get(into)?.node, room = target?.type === 'frame' && !own.has(into) ? where(into) : null
  if (room && layers.every(({ at }) => at.w * at.h < room.w * room.h)) {
    const all = middle(around(layers.map(({ at }) => at))), count = listOf(tree, into).length, flow = flows(tree, into)
    return made(tree, clip, layers.map(({ branch, at }, i) => ({ parent: into, ...(flow && { index: count + i }),
      props: changed(branch.node, { ...at, x: at.x - all.x + room.w / 2, y: at.y - all.y + room.h / 2, rotation: branch.node.rotation }).props })))
  }
  const homes = layers.map(({ parent }) => (same && parent && tree.branches.has(parent) ? parent : null))
  // As it was, unless it was in a frame that is not here.
  const props = layers.map(({ branch: { node }, parent, at }, i) => (homes[i] === parent ? { x: node.x, y: node.y } : changed(node, moved(() => at, node.id, null)).props as { x: number; y: number }))
  const screen = layers.map(({ branch }, i) => homes[i] === null && branch.node.type === 'frame'), screens = layers.flatMap(({ at }, i) => (screen[i] ? [at] : []))
  const there = tree.roots.map(({ node }) => where(node.id)), crowded = screens.some((one) => there.some((other) => over(one, other)))
  const aside = crowded ? beside(there).x - around(screens).x : 0
  // So far that no copy lies exactly on another layer.
  let off = 0
  while (layers.some((_, i) => !screen[i] && !flows(tree, homes[i]!) && listOf(tree, homes[i]!).some(({ x, y }) => x === props[i]!.x + off && y === props[i]!.y + off))) off += STEP
  const count = new Map<string, number>()
  return made(tree, clip, layers.map((_, i) => {
    const parent = homes[i]!, { x, y } = props[i]!
    if (screen[i]) return { parent, props: { ...props[i], x: x + aside } }
    if (!flows(tree, parent)) return { parent, props: { ...props[i], x: x + off, y: y + off } }
    const list = listOf(tree, parent), last = list.findLastIndex(({ id }) => layers.some(({ branch }) => branch.node.id === id)), before = count.get(parent) ?? 0
    count.set(parent, before + 1)
    return { parent, index: (last < 0 ? list.length : last + 1) + before, props: {} }
  }))
}

/** Puts copies where they are dropped. `by` is how far they were dragged on the canvas. */
export function landed(tree: Tree, clip: Clip, { parent, index, page }: Goal, by: Point, where: Where): { ops: Op[]; ids: string[] } {
  const went = { x: Math.round(by.x), y: Math.round(by.y) }
  return made(tree, clip, clip.layers.map(({ branch: { node }, parent: home, at }, i) => {
    const spot: Where = (id) => (id === node.id ? { ...at, x: at.x + went.x, y: at.y + went.y } : where(id)), props = changed(node, moved(spot, node.id, page ? null : parent)).props as { x: number; y: number; rotation: number }
    const { x, y, rotation } = props
    return { parent, ...(index !== undefined && { index: index + i }), props: home === parent ? { x, y, rotation } : props }
  }))
}
