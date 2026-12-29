import { head } from './arrow.ts'
import { read, write } from './color.ts'
import { NEAR, type Box } from './drag.ts'
import type { Fill } from './generated/Fill.ts'
import type { Gradient } from './generated/Gradient.ts'
import type { Linear } from './generated/Linear.ts'
import type { Node } from './node.ts'
import type { Stop } from './generated/Stop.ts'
import { resolve, type Tokens } from './token.ts'

export type Kind = 'color' | Gradient['type']

/** As Rust has it in fill.rs. */
const MIN_STOPS = 2
export const MAX_STOPS = 8

const percent = (part: number) => `${Math.round(part * 1e4) / 100}%`

/**
 * A color or gradient as CSS. `room` is how much larger than the box the painted area is on each side, such as "1em".
 * The gradient still belongs to the box, and only goes on around it. One between two points needs the size of the box
 * as `--w` and `--h`: see sized.ts.
 */
export function css(tokens: Tokens, fill: Fill | undefined, room?: `${number}em`): string | undefined {
  if (!fill || typeof fill !== 'object') return fill ? resolve(tokens, fill) as string | undefined : undefined
  const em = parseFloat(room ?? '0'), rounded = (n: number) => Math.round(n * 1e4) / 1e4
  const share = (part: number, em: number) => `${rounded(part)} * (100% - ${rounded(2 * em)}em)`
  const place = (part: number, em: number) => (em ? `calc(${rounded(em)}em + ${share(part, em)})` : percent(part))
  if (fill.type === 'radial') {
    const radius = em ? `calc(${share(fill.radius, em)})` : percent(fill.radius)
    return `radial-gradient(${radius} ${radius} at ${place(fill.x, em)} ${place(fill.y, em)}, ${fill.stops.map(({ at, color }) => `${resolve(tokens, color)} ${percent(at)}`).join(', ')})`
  }
  if (fill.from && fill.to) {
    const [[x, y], [endX, endY]] = [fill.from, fill.to], across = `${rounded(endX - x)} * var(--w)`, down = `${rounded(endY - y)} * var(--h)`, angle = `atan2(${across}, -1 * ${down})`
    // CSS starts at the middle of the box, and so far along the line from there are the start and each color.
    const start = `${rounded(x - 0.5)} * var(--w) * sin(${angle}) - ${rounded(y - 0.5)} * var(--h) * cos(${angle})`
    return `linear-gradient(${angle}, ${fill.stops.map(({ at, color }) => `${resolve(tokens, color)} calc(50% + ${start} + ${rounded(at)} * hypot(${across}, ${down}))`).join(', ')})`
  }
  // The room makes a slanted gradient longer by more than a straight one.
  const degrees = angleOf(fill), turn = degrees * Math.PI / 180, longer = em * (Math.abs(Math.sin(turn)) + Math.abs(Math.cos(turn)))
  return `linear-gradient(${degrees}deg, ${fill.stops.map(({ at, color }) => `${resolve(tokens, color)} ${place(at, longer)}`).join(', ')})`
}

/** Rust fills it in for each gradient without points. */
const angleOf = ({ angle }: Linear) => angle ?? 180

/** Where a straight gradient starts and ends in a box, in pixels. */
export function axis(fill: Linear, w: number, h: number): [Pair, Pair] {
  const { from, to } = fill
  return from && to ? [[from[0] * w, from[1] * h], [to[0] * w, to[1] * h]] : line(angleOf(fill), w, h)
}

/** Where a gradient is drawn: the whole box, what a vector fills of it, or as high as the head of an arrow. */
export function area(node: Node, { x, y, w: width, h: height }: Box, tokens: Tokens): Box {
  if (node.type === 'line' && (node.start === 'arrow' || node.end === 'arrow')) {
    const thick = resolve(tokens, node.strokeWidth) as number, high = thick ? height * head(thick).h / thick : height
    return { x, y: y + (height - high) / 2, w: width, h: high }
  }
  if (node.type !== 'vector') return { x, y, w: width, h: height }
  const [, , w, h] = node.viewBox, scale = Math.min(width / w, height / h)
  return { x: x + (width - w * scale) / 2, y: y + (height - h * scale) / 2, w: w * scale, h: h * scale }
}

/** The line of an angle in a box. As in CSS: the corners have exactly the first and last color. */
export function line(angle: number, w: number, h: number): [[number, number], [number, number]] {
  const turn = angle * Math.PI / 180, x = Math.sin(turn), y = -Math.cos(turn), half = (Math.abs(w * x) + Math.abs(h * y)) / 2
  return [[w / 2 - x * half, h / 2 - y * half], [w / 2 + x * half, h / 2 + y * half]]
}

/** A color that goes well with this one, and is not the same. */
function partner(color: string): string {
  const { h, s, v, a } = read(color)
  return write(s * v > 0.1 ? { h: (h + 60) % 360, s, v, a } : { h, s, v: v > 0.5 ? v - 0.4 : v + 0.4, a })
}

/** The same fill as a color, or as another type of gradient. */
export function turnInto(tokens: Tokens, fill: Fill | undefined, kind: Kind): Fill {
  if (typeof fill === 'object') {
    if (fill.type === kind) return fill
    if (kind === 'color') return fill.stops[0]!.color
  }
  const color = typeof fill === 'string' ? fill : write(read(''))
  if (kind === 'color') return color
  const stops = typeof fill === 'object' ? fill.stops : [{ at: 0, color }, { at: 1, color: partner(String(resolve(tokens, color))) }]
  return kind === 'linear' ? { type: kind, angle: 180, stops } : { type: kind, x: 0.5, y: 0.5, radius: 0.5, stops }
}

const place = (at: number) => Math.round(Math.min(1, Math.max(0, at)) * 1000) / 1000

/** Red, green and blue multiplied by the opacity, as the browser mixes them, and the opacity. */
const parts = (tokens: Tokens, { color }: Stop) => {
  const [r = 0, g = 0, b = 0, a = 255] = write(read(String(resolve(tokens, color)))).slice(1).match(/../g)!.map((part) => parseInt(part, 16))
  return [r * a / 255, g * a / 255, b * a / 255, a]
}
/** The color between two stops, from 0 for the first to 1 for the second. */
function between(tokens: Tokens, one: Stop, two: Stop, share: number): string {
  const end = parts(tokens, two), [r = 0, g = 0, b = 0, a = 0] = parts(tokens, one).map((part, i) => part + (end[i]! - part) * share), clear = a ? 255 / a : 0
  return write(read(`#${[r * clear, g * clear, b * clear, a].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`))
}

const STEPS = 8
/** Stops for SVG, which mixes the color and the opacity apart, so that a gradient looks as it does in CSS. */
export function even(tokens: Tokens, stops: Stop[]): Stop[] {
  const plain = stops.map(({ at, color }) => ({ at, color: write(read(String(resolve(tokens, color)))) }))
  const opacity = (stop: Stop) => parts(tokens, stop)[3]!
  const all = plain.slice(1).flatMap((to, i) => {
    const from = plain[i]!
    // What cannot be seen has no color of its own, and takes that of the other.
    if (!opacity(from)) return [{ ...from, color: `${to.color.slice(0, 7)}00` }, to]
    if (!opacity(to)) return [from, { ...to, color: `${from.color.slice(0, 7)}00` }]
    const steps = opacity(from) === opacity(to) ? 1 : STEPS
    return Array.from({ length: steps + 1 }, (_, n) => ({ at: from.at + (to.at - from.at) * n / steps, color: between(tokens, from, to, n / steps) }))
  })
  // Each stop in the middle ends one part and starts the next.
  return all.filter((stop, i) => stop.at !== all[i - 1]?.at || stop.color !== all[i - 1]?.color)
}

/** Adds a stop with the color that is there already, and says which one it is. */
export function add(tokens: Tokens, stops: Stop[], to: number): [Stop[], number] {
  if (stops.length >= MAX_STOPS) return [stops, 0]
  const at = place(to), next = stops.findIndex((stop) => stop.at > at), i = next < 0 ? stops.length : next
  const before = stops[i - 1] ?? stops[i]!, after = stops[i] ?? before, range = after.at - before.at, share = range ? (at - before.at) / range : 0
  return [stops.toSpliced(i, 0, { at, color: between(tokens, before, after, share) }), i]
}

export const drop = (stops: Stop[], i: number): Stop[] => (stops.length > MIN_STOPS ? stops.toSpliced(i, 1) : stops)

/** Moves a stop, but not past the ones next to it. */
export function shift(stops: Stop[], i: number, to: number): Stop[] {
  const at = Math.min(stops[i + 1]?.at ?? 1, Math.max(stops[i - 1]?.at ?? 0, place(to)))
  return stops.with(i, { ...stops[i]!, at })
}

type Pair = [number, number]

/** What is dragged on the canvas: where the first and last color are, or the middle and the edge of a round gradient. */
export function ends(fill: Gradient, w: number, h: number): [Pair, Pair] {
  if (fill.type === 'radial') return [[fill.x * w, fill.y * h], [(fill.x + fill.radius) * w, fill.y * h]]
  const [[x, y], [endX, endY]] = axis(fill, w, h), [first, last] = reach(fill), on = (at: number): Pair => [x + (endX - x) * at, y + (endY - y) * at]
  return [on(first), on(last)]
}
/** The first and last place of a color. Of a gradient between points, all the way when its colors are in one place. */
function reach({ from, stops }: Linear): Pair {
  const [first, last] = [stops[0]!.at, stops.at(-1)!.at]
  return from && first === last ? [0, 1] : [first, last]
}

const thousandth = (n: number) => Math.round(n * 1000) / 1000 + 0
/** A point as parts of a box. Finer than a pixel of a box that is large on the screen. */
const part = ([x, y]: readonly [number, number], w: number, h: number): Pair => [Math.round(x / w * 1e4) / 1e4 + 0, Math.round(y / h * 1e4) / 1e4 + 0]
/** The angle of a line, as CSS has it. */
const slant = (from: readonly [number, number], to: readonly [number, number]) => (Math.atan2(to[0] - from[0], from[1] - to[1]) * 180 / Math.PI + 360) % 360
/** The same in whole degrees, and straight or diagonal if it nearly is. For someone who drags. */
function heading(from: readonly [number, number], to: readonly [number, number]): number {
  const exact = slant(from, to), straight = Math.round(exact / 45) * 45
  return (Math.abs(exact - straight) <= NEAR ? straight : Math.round(exact)) % 360
}

/** The gradient with one end somewhere else. The other end stays, and the colors in between keep their share. */
export function aim(fill: Gradient, end: 0 | 1, to: readonly [number, number], w: number, h: number): Gradient {
  if (fill.type === 'radial') {
    return end ? { ...fill, radius: Math.max(0.01, thousandth(Math.abs(to[0] / w - fill.x))) } : { ...fill, x: thousandth(to[0] / w), y: thousandth(to[1] / h) }
  }
  const other = ends(fill, w, h)[1 - end]!, [from, until] = end ? [other, to] : [to, other], long = Math.hypot(until[0] - from[0], until[1] - from[1])
  if (long < 1) return fill
  if (!fill.from) return along(fill, from, until, w, h)
  // Straight if it nearly is. The end that is dragged gives way.
  const angle = heading(from, until), turn = angle * Math.PI / 180, step = [Math.sin(turn), -Math.cos(turn)] as const, sign = end ? 1 : -1
  const near = angle % 45 ? to : [other[0] + sign * step[0] * long, other[1] + sign * step[1] * long] as const, [a, b] = end ? [other, near] : [near, other]
  // The first and last color are there, and the ends of the line as far beyond them as before.
  const [first, last] = reach(fill), on = (at: number): Pair => [0, 1].map((i) => a[i]! + (b[i]! - a[i]!) * (at - first) / (last - first)) as Pair
  const start = part(on(0), w, h), stop = part(on(1), w, h)
  // Rust refuses a gradient from a point to itself.
  return start[0] === stop[0] && start[1] === stop[1] ? fill : { ...fill, from: start, to: stop }
}

/** Where a point is along the line of an angle. A color is the same all along a line across the gradient, so this is straight across from it. */
function beside(angle: number, w: number, h: number): (point: readonly [number, number]) => number {
  const [start, stop] = line(angle, w, h), way = [stop[0] - start[0], stop[1] - start[1]] as const, long = way[0] ** 2 + way[1] ** 2
  return (point) => place(((point[0] - start[0]) * way[0] + (point[1] - start[1]) * way[1]) / long)
}

/** The gradient along an angle, with its first and last color straight across from these two points. Colors that are all in one place are spread, so that the ends can be pulled apart. */
function along(fill: Linear & { type: 'linear' }, from: readonly [number, number], until: readonly [number, number], w: number, h: number): Gradient {
  const angle = heading(from, until), at = beside(angle, w, h)
  const first = at(from), last = at(until), old = fill.stops[0]!.at, range = fill.stops.at(-1)!.at - old
  if (first >= last) return fill
  return { type: 'linear', angle, stops: fill.stops.map((s, i) => ({ ...s, at: place(first + (last - first) * (range ? (s.at - old) / range : i / (fill.stops.length - 1))) })) }
}

/** The same gradient between two points, which can lie anywhere. */
export function pointed(fill: Gradient, w: number, h: number): Gradient {
  if (fill.type !== 'linear' || fill.from) return fill
  const [from, to] = axis(fill, w, h).map((point) => part(point, w, h)) as [Pair, Pair]
  return { type: 'linear', from, to, stops: fill.stops }
}
/** The same gradient along an angle, as far as that can be: then it starts and ends within the box. */
export function angled(fill: Gradient, w: number, h: number): Gradient {
  if (fill.type !== 'linear' || !fill.from) return fill
  const [from, to] = axis(fill, w, h), angle = Math.round(slant(from, to) * 10) / 10 % 360, at = beside(angle, w, h)
  return { type: 'linear', angle, stops: fill.stops.map((s) => ({ ...s, at: at([from[0] + (to[0] - from[0]) * s.at, from[1] + (to[1] - from[1]) * s.at]) })) }
}
