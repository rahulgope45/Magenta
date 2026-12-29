import { around, type Box, type Handle, type Point } from './drag.ts'
import type { Where } from './group.ts'
import { outermost } from './several.ts'
import { letters, resolve } from './token.ts'
import { layersIn, layoutAround, turn, type Branch, type Preview, type Tree } from './tree.ts'
import { kept, type Node } from './node.ts'

const ZERO = { x: 0, y: 0 }
/** The smallest and largest step at once. */
const LEAST = 0.01, MOST = 100
/** The highest values that the format has for these. */
const LIMITS: Record<string, number> = { blur: 200, glass: 100 }
const LEAST_GRAIN = 0.5, MOST_GRAIN = 20
const hundredth = (n: number) => Math.round(n * 100) / 100 + 0

/** How many times as large something gets. `by` is how far the handle went, along the sides of the box. From the `middle` out, both sides grow. */
export function factor({ w, h }: { w: number; h: number }, handle: Handle, by: Point, middle = false): number {
  const across = handle.x * w, down = handle.y * h, whole = across * across + down * down, side = Math.max(w, h)
  // Nothing is so many times as large as nothing.
  if (!whole) return 1
  const exact = 1 + (by.x * across + by.y * down) / whole * (middle ? 2 : 1)
  // The longer side gets a whole number of pixels. A thin layer would jump if the other one did.
  return Math.max(LEAST, Math.round(side * exact) / side)
}

/** The point that stays where it is: across from the handle, or without one the middle. */
export function anchor({ x, y, w, h, angle }: Box & { angle: number }, handle: Handle | null): Point {
  const middle = { x: x + w / 2, y: y + h / 2 }
  return handle ? around({ x: middle.x - handle.x * w / 2, y: middle.y - handle.y * h / 2 }, middle, angle) : middle
}

/** What the user typed, such as `2`, `1.5x` or `50%`, or what is wrong with it. */
export function times(typed: string): number | string {
  const [, digits, sign] = /^\s*(\d+(?:[.,]\d+)?)\s*(%|x|×)?\s*$/i.exec(typed) ?? [], by = Number(digits?.replace(',', '.')) / (sign === '%' ? 100 : 1)
  return by >= LEAST && by <= MOST ? by : `"${typed.trim()}" is not a size to scale to. Use a number such as 2 or 50%, from 1% to 10,000%.`
}

/** The properties of a layer that are a length, when it gets this many times as large. Its size is apart, because that can be `hug` or `fill`. */
function lengths(tree: Tree, node: Node, by: number): Record<string, unknown> {
  const grown = (value: string | number | undefined, limit = Infinity) => Math.min(limit, hundredth((resolve(tree.tokens, value) as number) * by)), props: Record<string, unknown> = {}
  // The thickness of a vector is in its own measure, which grows with its box.
  for (const key of ['blur', 'glass', 'radius', 'gap', ...(node.type === 'vector' ? [] : ['strokeWidth'])]) {
    const value = (node as unknown as Record<string, string | number | undefined>)[key]
    if (value !== undefined && resolve(tree.tokens, value) !== 0) props[key] = grown(value, LIMITS[key])
  }
  if ('grain' in node && node.grain) props.grainSize = Math.max(LEAST_GRAIN, grown(node.grainSize, MOST_GRAIN))
  if (node.type === 'frame') {
    const { padding } = node, sides = typeof padding === 'object' ? Object.entries(padding).map(([side, value]) => [side, grown(value)] as const) : null
    // It stays written as it was: for all sides, for two and two, or for each.
    const now = !sides ? grown(padding as number | string) : Array.isArray(padding) ? sides.map(([, value]) => value) : Object.fromEntries(sides)
    if (sides ? sides.some(([, value]) => value) : now) props.padding = now
  }
  if ('shadows' in node && node.shadows.length) props.shadows = node.shadows.map((shadow) => ({ ...shadow, x: grown(shadow.x), y: grown(shadow.y), blur: grown(shadow.blur), spread: grown(shadow.spread) }))
  if (node.type === 'text') {
    const { font, size, weight, lineHeight, letterSpacing, italic } = letters(tree.styles, node)
    // The style is for other texts too, so this one gets letters of its own.
    // A preview has null where the style is taken away.
    if (node.style != null) Object.assign(props, { style: null, font, weight, lineHeight, letterSpacing, italic })
    props.size = grown(size)
  }
  return props
}

/**
 * Makes layers this many times as large, with all that is in them and all that is a length. `at` is the point on the
 * canvas that stays where it is. In a row or column the frame decides where they are.
 */
export function scaled(tree: Tree, ids: readonly string[], by: number, at: Point, where: Where): Preview[] {
  if (by === 1) return []
  const sizeOf = (node: Node) => Object.fromEntries((['w', 'h'] as const).flatMap((side, i) => {
    const value = side in node ? (node as { w: unknown; h: unknown })[side] : undefined
    // A vector that hugs is as large as its own measure says, whatever is around it.
    const now = node.type === 'vector' && value === 'hug' ? node.viewBox[i === 0 ? 2 : 3] : value
    return typeof now === 'number' ? [[side, hundredth(now * by)]] : []
  }))
  const inside = ({ node, children }: Branch): Preview[] => children.flatMap((child) => [{
    id: child.node.id,
    props: { ...(layoutAround(tree, child.node.id) === 'none' && kept(tree.tokens, child.saved, { x: hundredth(child.node.x * by), y: hundredth(child.node.y * by) })), ...sizeOf(child.node), ...lengths(tree, child.node, by) },
  }, ...inside(child)])
  return outermost(tree, ids).flatMap((id) => {
    const branch = tree.branches.get(id)!, { node } = branch, old = where(id), parent = tree.parents.get(id), size: Record<string, number> = sizeOf(node)
    // What filled its frame would stay as large as that.
    if (node.w === 'fill') size.w = hundredth(old.w * by)
    if ('h' in node && node.h === 'fill') size.h = hundredth(old.h * by)
    const middle = anchor(old, null), went = around({ x: (middle.x - at.x) * (by - 1), y: (middle.y - at.y) * (by - 1) }, ZERO, parent ? -turn(tree, parent) : 0)
    // It is placed by its corner, and grows around its middle.
    const place = { x: hundredth(node.x + went.x - old.w * (by - 1) / 2), y: hundredth(node.y + went.y - old.h * (by - 1) / 2) }
    return [{ id, props: { ...(layoutAround(tree, id) === 'none' && kept(tree.tokens, branch.saved, place)), ...size, ...lengths(tree, node, by) } }, ...inside(branch)]
  })
}

/**
 * Whether scaling these layers still comes to the same after the design has changed, such as when an agent gave one another
 * color. `where` is where they were before that.
 */
export function alike(one: Tree, other: Tree, ids: readonly string[], where: Where): boolean {
  const layers = (tree: Tree) => ids.flatMap((id) => layersIn(tree, id)).map((id) => {
    const { node } = tree.branches.get(id)!
    // Other words make a text wider, and it is placed by how wide it was.
    // Grain stops at a smallest and a largest size, so scaling can hide a change of it.
    return [id, tree.parents.get(id), node.type === 'text' && node.text, 'grain' in node && node.grain > 0 && node.grainSize]
  })
  if (JSON.stringify(layers(one)) !== JSON.stringify(layers(other))) return false
  // Rust writes the keys of an object in an order of its own.
  const sorted = (_: string, value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value)
  // Half, because at most sizes a high blur stops at the same limit as a higher one.
  const [a, b] = [one, other].map((tree) => JSON.stringify(scaled(tree, ids, 0.5, ZERO, where), sorted))
  return a === b
}
