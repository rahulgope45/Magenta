import type { Box, Point } from './drag.ts'
import { beside, freeId } from './draw.ts'
import type { Goal } from './drop.ts'
import type { Op } from './generated/Op.ts'
import { changed, moved, type Where } from './group.ts'
import { outermost } from './several.ts'
import { letters, resolve, type Styles, type Tokens } from './token.ts'
import { ids as taken, inOrder, type Branch, type Tree } from './tree.ts'
import { kept, placed, type Node, type Saved } from './node.ts'

/** A layer with what is in it. */
type Copied = { node: Saved; children: Copied[] }
/** What is copied, with all that another design needs to draw it. It goes through the clipboard as text. */
export type Clip = {
  magenta: 1
  design: string
  layers: { branch: Copied; parent: string | null; /** Its place among the others there. */ index: number; /** Where it was on the canvas. */ at: ReturnType<Where> }[]
  tokens: Tokens
  styles: Styles
}

/** The kind of data that it is in the clipboard. */
export const KIND = 'application/x-magenta'
/** How far a copy is from what it lies on. */
const STEP = 10
/** The longest that an id is before its number. Rust takes 64 characters in all. */
const LONGEST = 58
/** What is not a value, so a "$" in it is only a letter. */
const WORDS = new Set(['id', 'name', 'type', 'text', 'path', 'file', 'style'])

const copied = ({ saved, children }: Branch): Copied => ({ node: saved, children: children.map(copied) })

export function clipOf(tree: Tree, ids: readonly string[], where: Where, design: string): Clip {
  const layers = inOrder(tree, outermost(tree, ids)).map((id) => {
    const parent = tree.parents.get(id) ?? null
    return { branch: copied(tree.branches.get(id)!), parent, index: listOf(tree, parent).findIndex((node) => node.id === id), at: where(id) }
  })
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
function local(tree: Tree, { tokens, styles }: Clip, node: Saved): Saved {
  const plain = (value: unknown, key = ''): unknown => {
    if (WORDS.has(key)) return value
    if (Array.isArray(value)) return value.map((one) => plain(one))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, plain(one, key)]))
    if (typeof value !== 'string' || !value.startsWith('$')) return value
    // One of the same name can be a color here and a number there.
    const own = resolve(tokens, value)
    return own === undefined || typeof resolve(tree.tokens, value) === typeof own ? value : own
  }
  if (node.type !== 'text' || node.style === undefined || tree.styles[node.style]) return plain(node) as Saved
  const { style: _, ...rest } = node
  return plain({ ...rest, ...letters(styles, node) }) as Saved
}

/** Where a copy goes, and what is different there. */
type Place = { parent: string | null; index?: number; props: object }

/** Creates the layers at these places, with new ids. */
function made(tree: Tree, clip: Clip, places: Place[]): { ops: Op[]; ids: string[] } {
  const used = new Set<string>(), all = taken(tree), ops: Op[] = []
  const add = ({ node, children }: Copied, { parent, index, props }: Place): string => {
    // Its own if that is free, as after cutting. After "card-2" comes "card-3".
    const has = (one: string) => used.has(one) || all.has(one), id = has(node.id) ? freeId({ has }, (node.id.replace(/-\d+$/, '') || node.id).slice(0, LONGEST)) : node.id
    used.add(id)
    const own = local(tree, clip, node)
    ops.push({ op: 'create', parent, ...(index !== undefined && { index }), node: { ...own, ...kept(tree.tokens, own, props), id, ...('children' in node && { children: [] }) } as Node })
    for (const child of children) add(child, { parent: id, props: {} })
    return id
  }
  return { ids: clip.layers.map(({ branch }, i) => add(branch, places[i]!)), ops }
}

/** What a free layer can lie on. In a row or column, the place that is saved for the others says nothing. */
const loose = (tree: Tree, parent: string | null) => listOf(tree, parent).filter(({ free }) => free || !flows(tree, parent))
const listOf = (tree: Tree, parent: string | null) => (parent ? tree.branches.get(parent)!.children : tree.roots).map(({ node }) => node)
const flows = (tree: Tree, parent: string | null) => { const node = parent ? tree.branches.get(parent)!.node : null; return node?.type === 'frame' && node.layout !== 'none' }
const middle = ({ x, y, w, h }: Box): Point => ({ x: x + w / 2, y: y + h / 2 })
const around = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}
const over = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** How far copies go on, so that none lies exactly on another layer of its list. */
function clear(copies: { at: Point; list: Node[] }[]): number {
  let off = 0
  while (copies.some(({ at, list }) => list.some(({ x, y }) => x === at.x + off && y === at.y + off))) off += STEP
  return off
}

/** What was pasted, and the frame that was selected for it, if there was one. */
export type Pasted = { ids: string[]; into: string | null }
/** What is selected, and what was pasted last: a copy does not go into itself. */
type Here = { design: string; selection: readonly string[]; recent?: Pasted | undefined }

/** Puts copies in the design: in the frame that is selected, or else next to the originals. */
export function pasted(tree: Tree, clip: Clip, { design, selection, recent }: Here, where: Where): { ops: Op[] } & Pasted {
  const { layers } = clip, same = design === clip.design, copies = same ? layers.map(({ branch }) => branch.node.id) : [], last = recent?.ids ?? []
  // The copy before is selected now, and the next one goes to the same frame. But a copy of that copy goes next to it.
  const again = recent?.into && selection.length === last.length && last.every((id) => selection.includes(id)) && !copies.some((id) => last.includes(id)) ? recent.into : null
  const into = again ?? (selection.length === 1 && ![...last, ...copies].includes(selection[0]!) ? selection[0]! : ''), room = tree.branches.get(into)?.node.type === 'frame' ? where(into) : null
  if (room && layers.every(({ at }) => at.w * at.h < room.w * room.h)) {
    // As they were to each other in their frame, which can be turned. Those of another frame go along with the first one.
    const [first] = layers as [Clip['layers'][number]], home = { x: 0, y: 0, w: 0, h: 0, angle: first.at.angle - first.branch.node.rotation }
    const level = layers.map(({ at }) => moved((id) => (id === 'at' ? at : home), 'at', 'home'))
    const all = middle(around(level)), list = listOf(tree, into), others = loose(tree, into), flow = flows(tree, into) && !layers.every(({ branch }) => branch.node.free)
    const spots = level.map((one, i) => changed(placed(clip.tokens, layers[i]!.branch.node), { ...one, x: one.x - all.x + room.w / 2, y: one.y - all.y + room.h / 2 }).props as { x: number; y: number }), off = flow ? 0 : clear(spots.map((at) => ({ at, list: others })))
    return { ...made(tree, clip, spots.map((props, i) => ({ parent: into, ...(flow && { index: list.length + i }), props: { ...props, x: props.x + off, y: props.y + off } }))), into }
  }
  const homes = layers.map(({ parent }) => (same && parent && tree.branches.has(parent) ? parent : null))
  const props = layers.map(({ branch, parent, at }, i): Point => {
    const home = homes[i]!, node = placed(clip.tokens, branch.node)
    // It was in a frame that is not here.
    if (home !== parent) return changed(node, moved(() => at, node.id, null)).props as Point
    if (!home || tree.branches.get(home)!.node.type !== 'group') return { x: node.x, y: node.y }
    // A group can start somewhere else by now, because it fits what is left in it.
    const now = listOf(tree, home).find(({ id }) => id === node.id)
    return now ? { x: now.x, y: now.y } : changed(node, moved((id) => (id === node.id ? at : where(id)), node.id, home)).props as Point
  })
  const screen = layers.map(({ branch }, i) => homes[i] === null && branch.node.type === 'frame'), screens = layers.flatMap(({ at }, i) => (screen[i] ? [at] : []))
  const there = tree.roots.map(({ node }) => where(node.id)), crowded = screens.some((one) => there.some((other) => over(one, other)))
  const aside = crowded ? beside(there).x - around(screens).x : 0
  const inLine = (i: number) => flows(tree, homes[i]!) && !layers[i]!.branch.node.free
  // Without the original in its row or column, it was cut, and comes back to its place.
  const wasCut = (i: number) => flows(tree, homes[i]!) && !listOf(tree, homes[i]!).some(({ id }) => id === layers[i]!.branch.node.id)
  const off = clear(props.flatMap((at, i) => (screen[i] || inLine(i) || wasCut(i) ? [] : [{ at, list: loose(tree, homes[i]!) }])))
  const count = new Map<string, number>()
  return { into: null, ...made(tree, clip, layers.map((_, i) => {
    const parent = homes[i]!, { x, y } = props[i]!
    if (screen[i]) return { parent, props: { ...props[i], x: x + aside } }
    if (!inLine(i) && !wasCut(i)) return { parent, props: { ...props[i], x: x + off, y: y + off } }
    const list = listOf(tree, parent), last = list.findLastIndex(({ id }) => layers.some(({ branch }, other) => inLine(other) && branch.node.id === id)), before = count.get(parent) ?? 0
    count.set(parent, before + 1)
    return { parent, index: wasCut(i) || last < 0 ? Math.min(layers[i]!.index, list.length + before) : last + 1 + before, props: {} }
  })) }
}

/** Puts copies where they are dropped. `by` is how far they were dragged on the canvas. */
export function landed(tree: Tree, clip: Clip, { parent, index, page }: Goal, by: Point, where: Where): { ops: Op[]; ids: string[] } {
  const went = { x: Math.round(by.x), y: Math.round(by.y) }
  return made(tree, clip, clip.layers.map(({ branch, parent: home, at }, i) => {
    const node = placed(clip.tokens, branch.node), spot: Where = (id) => (id === node.id ? { ...at, x: at.x + went.x, y: at.y + went.y } : where(id)), props = changed(node, moved(spot, node.id, page ? null : parent)).props as { x: number; y: number; rotation: number }
    const { x, y, rotation } = props
    return { parent, ...(index !== undefined && { index: index + i }), props: home === parent ? { x, y, rotation } : props }
  }))
}
