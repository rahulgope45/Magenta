import type { Point } from './drag.ts'
import { called, EVERY, type Pen } from './draw.ts'
import { resolve, type Tokens } from './token.ts'
import type { Node } from './node.ts'

/** A point that the hand went through, and when, in milliseconds. */
export type Dot = Point & { t: number }
/** The color and thickness of what is drawn. */
export type Look = { color: string; size: number }

export type { Pen }
/** How they are at first. */
export const LOOKS: Record<Pen, Look> = { pencil: { color: '#1A1A1A', size: 4 }, brush: { color: '#1A1A1A', size: 16 } }
const SIZES = [0.5, 200] as const

/** The look with another color or size, or what is wrong with that. */
export function looked(look: Look, key: keyof Look, value: unknown, tokens: Tokens): Look | string {
  if (key === 'size') return typeof value === 'number' && value >= SIZES[0] && value <= SIZES[1] ? { ...look, size: value } : `The size can be ${SIZES.join(' to ')}.`
  return typeof value === 'string' && (value.startsWith('$') ? typeof resolve(tokens, value) === 'string' : /^#([\da-f]{6}|[\da-f]{8})$/i.test(value)) ? { ...look, color: value } : 'Use a color such as #D6006C, or a token that is one.'
}

/** The look for a line that is drawn now. An agent can have taken its token away since it was chosen, or made it a number. */
export const usable = (pen: Pen, look: Look, tokens: Tokens): Look => (typeof resolve(tokens, look.color) === 'string' ? look : { ...look, color: LOOKS[pen].color })

/** How far, on the screen, a line can be from where the hand went. */
const CLOSE = 0.5
/** From here on a turn is a corner, and not a bend. In radians. */
const SHARP = 1.4
/** The thinnest that a brush gets, as a part of its size. */
const THIN = 0.3
/** How fast the hand is, in pixels per millisecond, when a brush has lost about two thirds of what it can lose. */
const FAST = 0.6
/** The time around a point that says how fast the hand was there. A mouse reports too unevenly to go by two points. */
const AROUND = 30

/** A point on the line, with half its thickness there. */
type Knot = Point & { r: number }
const apart = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
const mix = (a: number, b: number, c: number) => (a + 2 * b + c) / 4

/** Takes the shaking out. The ends stay where they are. */
function calm(knots: Knot[]): Knot[] {
  if (knots.length < 5) return knots
  let now = knots
  for (let pass = 0; pass < 2; pass++) {
    const last = now
    now = last.map((at, i) => {
      const a = last[i - 1], b = last[i + 1]
      return a && b ? { x: mix(a.x, at.x, b.x), y: mix(a.y, at.y, b.y), r: mix(a.r, at.r, b.r) } : at
    })
  }
  return now
}

/** Leaves out the points that are nearly on the line between others. The thickness counts as a third direction. */
export function simplified<T extends Point & { r?: number }>(points: T[], close: number): T[] {
  const kept = new Set([0, points.length - 1]), todo: [number, number][] = [[0, points.length - 1]]
  for (let next = todo.pop(); next; next = todo.pop()) {
    const [from, to] = next, a = points[from]!, b = points[to]!
    const [dx, dy, dr] = [b.x - a.x, b.y - a.y, (b.r ?? 0) - (a.r ?? 0)], long = dx * dx + dy * dy + dr * dr
    let far = close, at = -1
    for (let i = from + 1; i < to; i++) {
      const p = points[i]!, [px, py, pr] = [p.x - a.x, p.y - a.y, (p.r ?? 0) - (a.r ?? 0)]
      const part = long ? Math.max(0, Math.min(1, (px * dx + py * dy + pr * dr) / long)) : 0, off = Math.hypot(px - dx * part, py - dy * part, pr - dr * part)
      if (off > far) { far = off; at = i }
    }
    if (at > 0) { kept.add(at); todo.push([from, at], [at, to]) }
  }
  return points.filter((_, i) => kept.has(i))
}

/** How thick a brush is at each point: the faster the hand, the thinner. */
function pressed(dots: Dot[], size: number, zoom: number): Knot[] {
  const gone = [0]
  for (let i = 1; i < dots.length; i++) gone.push(gone[i - 1]! + apart(dots[i - 1]!, dots[i]!))
  let from = 0, to = 0
  return dots.map(({ x, y, t }) => {
    while (dots[from]!.t < t - AROUND) from++
    while (to < dots.length - 1 && dots[to]!.t < t + AROUND) to++
    const speed = (gone[to]! - gone[from]!) * zoom / Math.max(1, dots[to]!.t - dots[from]!.t)
    return { x, y, r: size / 2 * (THIN + (1 - THIN) * Math.exp(-speed / FAST)) }
  })
}

/** Which way the line goes where it comes to a knot and where it leaves it, with a length of 1. They differ in a corner. */
type Way = { into: Point; out: Point; turn: number }
function ways(knots: Knot[]): Way[] {
  const legs = knots.slice(1).map((b, i) => { const a = knots[i]!, long = apart(a, b) || 1; return { x: (b.x - a.x) / long, y: (b.y - a.y) / long, long } })
  return knots.map((_, i) => {
    const before = legs[i - 1] ?? legs[i]!, after = legs[i] ?? before, turn = Math.abs(Math.atan2(before.x * after.y - before.y * after.x, before.x * after.x + before.y * after.y))
    if (turn > SHARP) return { into: before, out: after, turn }
    // The shorter leg says more about the bend here.
    const x = before.x * after.long + after.x * before.long, y = before.y * after.long + after.y * before.long, long = Math.hypot(x, y) || 1, both = { x: x / long, y: y / long }
    return { into: both, out: both, turn }
  })
}

/** A path that is written while it is built, and all that it reaches. */
function writer(digits: number) {
  const seen: Point[] = [], round = (n: number) => Math.round(n * digits) / digits + 0
  let build: ((left: number, top: number) => string)[] = []
  const pair = ({ x, y }: Point) => (left: number, top: number) => `${round(x - left)} ${round(y - top)}`
  let pen: Point = { x: 0, y: 0 }
  return {
    reach: ({ x, y, r }: Knot) => { seen.push({ x: x - r, y: y - r }, { x: x + r, y: y + r }) },
    start: (at: Point) => { pen = at; const to = pair(at); build.push((l, t) => `M${to(l, t)}`) },
    /** A curve that leaves in one direction and arrives in another. */
    curve: (out: Point, into: Point, end: Point) => {
      const long = apart(pen, end) / 3, a = pen, b = { x: a.x + out.x * long, y: a.y + out.y * long }, c = { x: end.x - into.x * long, y: end.y - into.y * long }
      for (const s of [0.25, 0.5, 0.75]) {
        const at = (p: 'x' | 'y') => (1 - s) ** 3 * a[p] + 3 * (1 - s) ** 2 * s * b[p] + 3 * (1 - s) * s * s * c[p] + s ** 3 * end[p]
        seen.push({ x: at('x'), y: at('y') })
      }
      const [one, two, three] = [pair(b), pair(c), pair(end)]
      build.push((l, t) => `C${one(l, t)} ${two(l, t)} ${three(l, t)}`)
      pen = end
    },
    /** Half a circle, clockwise. */
    half: (r: number, end: Point) => { const to = pair(end); build.push((l, t) => `A${round(r)} ${round(r)} 0 0 1 ${to(l, t)}`); pen = end },
    add: (text: string) => { build.push(() => text) },
    /** The path where it was drawn. */
    path: () => build.map((part) => part(0, 0)).join(''),
    /** The box around it in whole pixels, with `more` on each side, and the path as it is from its corner. */
    done: (more: number) => {
      const xs = seen.map(({ x }) => x), ys = seen.map(({ y }) => y), low = (all: number[]) => all.reduce((a, b) => Math.min(a, b)), high = (all: number[]) => all.reduce((a, b) => Math.max(a, b))
      // Without the noise of sums like 0.1 + 0.2, which would make it a pixel larger.
      const x = Math.floor(low(xs) - more + 1e-6) + 0, y = Math.floor(low(ys) - more + 1e-6) + 0, w = Math.max(1, Math.ceil(high(xs) + more - 1e-6) - x), h = Math.max(1, Math.ceil(high(ys) + more - 1e-6) - y)
      const path = build.map((part) => part(x, y)).join('')
      build = []
      return { x, y, w, h, viewBox: [0, 0, w, h] as [number, number, number, number], path }
    },
  }
}

/** The outline of a brush line: pieces with round ends that lie over each other in corners, where one outline would cross itself. */
function outline(to: ReturnType<typeof writer>, knots: Knot[]) {
  const all = ways(knots)
  const side = ({ x, y, r }: Knot, way: Point, which: 1 | -1): Point => ({ x: x + way.y * r * which, y: y - way.x * r * which })
  const back = ({ x, y }: Point): Point => ({ x: -x, y: -y })
  for (let from = 0; from < knots.length - 1;) {
    let end = from + 1
    for (; end < knots.length - 1; end++) {
      const { turn } = all[end]!, { r } = knots[end]!
      if (turn > SHARP || turn * r > Math.min(apart(knots[end - 1]!, knots[end]!), apart(knots[end]!, knots[end + 1]!))) break
    }
    // Between two corners a knot has only one way. At the ends of a piece it is the one on this side.
    const way = (i: number) => (i === from ? all[i]!.out : all[i]!.into)
    to.start(side(knots[from]!, way(from), 1))
    for (let i = from + 1; i <= end; i++) to.curve(way(i - 1), way(i), side(knots[i]!, way(i), 1))
    to.half(knots[end]!.r, side(knots[end]!, way(end), -1))
    for (let i = end - 1; i >= from; i--) to.curve(back(way(i + 1)), back(way(i)), side(knots[i]!, way(i), -1))
    to.half(knots[from]!.r, side(knots[from]!, way(from), 1))
    to.add('Z')
    from = end
  }
}

/** What the hand went around, as a path that ends where it began. No further than `close` from where the hand went. */
export function closed(points: readonly Point[], close: number): string {
  const [first] = points, to = writer(close < 0.25 ? 100 : 10)
  const knots = simplified(calm([...points, first!].map(({ x, y }) => ({ x, y, r: 0 }))), close).filter((at, i, all) => !i || apart(all[i - 1]!, at) > 0), all = ways(knots)
  to.start(knots[0]!)
  for (let i = 1; i < knots.length; i++) to.curve(all[i - 1]!.out, all[i]!.into, knots[i]!)
  to.add('Z')
  return to.path()
}

/** What the hand has drawn, as a layer. `zoom` is how large the canvas is shown, because the hand is as steady and as fast on any. */
export function drawn(pen: Pen, id: string, dots: Dot[], { color, size }: Look, zoom = 1): Node {
  // Where the hand rested there is only one point, from when it came to when it left.
  const went = dots.filter((dot, i) => !i || i === dots.length - 1 || apart(dots[i - 1]!, dot) > 0)
  const knots = simplified(calm(pen === 'brush' ? pressed(went, size, zoom) : went.map(({ x, y }) => ({ x, y, r: size / 2 }))), CLOSE / zoom).filter((at, i, all) => !i || apart(all[i - 1]!, at) > 0)
  const to = writer(zoom < 2 ? 10 : 100), [first] = knots as [Knot]
  for (const knot of knots) to.reach(pen === 'brush' ? knot : { ...knot, r: 0 })
  if (pen === 'brush' && knots.length > 1) outline(to, knots)
  else if (pen === 'brush') {
    const { x, y, r } = first, left = { x: x - r, y }
    to.start(left); to.half(r, { x: x + r, y }); to.half(r, left); to.add('Z')
  } else {
    to.start(first)
    const all = knots.length > 1 ? ways(knots) : []
    for (let i = 1; i < knots.length; i++) to.curve(all[i - 1]!.out, all[i]!.into, knots[i]!)
    // A line without a length has no ends that could be round.
    if (knots.length === 1) to.add('h.01')
  }
  const paint = pen === 'pencil' ? { stroke: color, strokeWidth: size, strokeCap: 'round' as const } : { fill: color, strokeWidth: 1, strokeCap: 'butt' as const }
  return { ...EVERY, id, name: called(id), type: 'vector', ...to.done(pen === 'pencil' ? size / 2 : 0), ...paint, fillRule: 'nonzero' }
}
