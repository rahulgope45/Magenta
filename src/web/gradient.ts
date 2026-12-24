import { read, write } from './color.ts'
import type { Fill } from './generated/Fill.ts'
import type { Gradient } from './generated/Gradient.ts'
import type { Stop } from './generated/Stop.ts'
import { resolve, type Tokens } from './token.ts'

export type Kind = 'color' | Gradient['type']

/** As Rust has it in fill.rs. */
const MIN_STOPS = 2
export const MAX_STOPS = 8

const percent = (part: number) => `${Math.round(part * 1e4) / 100}%`

/** A color or gradient as CSS. */
export function css(tokens: Tokens, fill: Fill | undefined): string | undefined {
  if (typeof fill !== 'object') return resolve(tokens, fill) as string | undefined
  const stops = fill.stops.map(({ at, color }) => `${resolve(tokens, color)} ${percent(at)}`).join(', ')
  return fill.type === 'linear' ? `linear-gradient(${fill.angle}deg, ${stops})`
    : `radial-gradient(${percent(fill.radius)} ${percent(fill.radius)} at ${percent(fill.x)} ${percent(fill.y)}, ${stops})`
}

/** Where a straight gradient starts and ends in a box. As in CSS: the corners have exactly the first and last color. */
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

/** Red, green and blue multiplied by the opacity, as the browser mixes them. */
const parts = (color: string) => {
  const [r = 0, g = 0, b = 0, a = 255] = color.slice(1).match(/../g)!.map((part) => parseInt(part, 16))
  return [r * a / 255, g * a / 255, b * a / 255, a]
}

/** Adds a stop with the color that is there already, and says which one it is. */
export function add(tokens: Tokens, stops: Stop[], to: number): [Stop[], number] {
  if (stops.length >= MAX_STOPS) return [stops, 0]
  const at = place(to), next = stops.findIndex((stop) => stop.at > at), i = next < 0 ? stops.length : next
  const before = stops[i - 1] ?? stops[i]!, after = stops[i] ?? before, range = after.at - before.at, share = range ? (at - before.at) / range : 0
  const [one, two] = [before, after].map((stop) => parts(String(resolve(tokens, stop.color)))) as [number[], number[]]
  const [r = 0, g = 0, b = 0, a = 0] = one.map((part, j) => part + (two[j]! - part) * share), clear = a ? 255 / a : 0
  const hex = [r * clear, g * clear, b * clear, a].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')
  return [stops.toSpliced(i, 0, { at, color: write(read(`#${hex}`)) }), i]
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
  const [[x, y], [endX, endY]] = line(fill.angle, w, h), on = ({ at }: Stop): Pair => [x + (endX - x) * at, y + (endY - y) * at]
  return [on(fill.stops[0]!), on(fill.stops.at(-1)!)]
}

/** So close to a straight or diagonal line, in degrees, that this is what was meant. */
const NEAR = 3

/** The gradient with one end somewhere else. The other end stays, and the colors in between keep their share. */
export function aim(fill: Gradient, end: 0 | 1, to: readonly [number, number], w: number, h: number): Gradient {
  const thousandth = (n: number) => Math.round(n * 1000) / 1000 + 0
  if (fill.type === 'radial') {
    return end ? { ...fill, radius: Math.max(0.01, thousandth(Math.abs(to[0] / w - fill.x))) } : { ...fill, x: thousandth(to[0] / w), y: thousandth(to[1] / h) }
  }
  const other = ends(fill, w, h)[1 - end]!, [from, until] = end ? [other, to] : [to, other], x = until[0] - from[0], y = until[1] - from[1]
  if (Math.hypot(x, y) < 1) return fill
  const exact = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360, straight = Math.round(exact / 45) * 45
  const angle = (Math.abs(exact - straight) <= NEAR ? straight : Math.round(exact)) % 360
  // A color is the same all along a line across the gradient. So on the new line, each end is straight across from its place.
  const [start, stop] = line(angle, w, h), along = [stop[0] - start[0], stop[1] - start[1]] as const, long = along[0] ** 2 + along[1] ** 2
  const at = (point: readonly [number, number]) => place(((point[0] - start[0]) * along[0] + (point[1] - start[1]) * along[1]) / long)
  const first = at(from), last = at(until), old = fill.stops[0]!.at, range = fill.stops.at(-1)!.at - old
  if (first >= last) return fill
  return { ...fill, angle, stops: fill.stops.map((s, i) => ({ ...s, at: place(first + (last - first) * (range ? (s.at - old) / range : i / (fill.stops.length - 1))) })) }
}
