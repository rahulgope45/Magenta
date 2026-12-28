import type { Box, Point } from './drag.ts'

/** A line that others can be level with: where it is on one axis, and from where to where it goes on the other. */
type Stick = { at: number; from: number; to: number; middle: boolean }
export type Sticks = { x: Stick[]; y: Stick[] }
/** Which sides of a box are dragged: the left or top one, and the right or bottom one. */
export type Sides = { x: readonly [boolean, boolean]; y: readonly [boolean, boolean] }
export const ALL: Sides = { x: [true, true], y: [true, true] }

const along = (start: number, length: number, from: number, across: number): Stick[] =>
  [0, 0.5, 1].map((part) => ({ at: start + length * part, from, to: from + across, middle: part === 0.5 }))
/** The edges and middles of these boxes. */
export const sticks = (boxes: Box[]): Sticks => ({ x: boxes.flatMap(({ x, y, w, h }) => along(x, w, y, h)), y: boxes.flatMap(({ x, y, w, h }) => along(y, h, x, w)) })

/** How far the nearest line is from a side or the middle, and where it is. Null when none is near enough. */
function nearest(start: number, end: number, [first, last]: readonly [boolean, boolean], lines: Stick[], reach: number): { by: number; at: number } | null {
  const own = [...(first ? [{ at: start, middle: false }] : []), ...(first && last && end > start ? [{ at: (start + end) / 2, middle: true }] : []), ...(last ? [{ at: end, middle: false }] : [])]
  let best: { by: number; at: number } | null = null
  for (const { at, middle } of own) for (const line of lines) {
    const by = line.at - at
    // A bit of room, for what is measured and for sums like 0.1 + 0.2.
    if (line.middle === middle && Math.abs(by) <= reach + 0.01 && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, at: line.at }
  }
  return best
}

/**
 * How much further a box goes that was dragged `by` so far, to be level with something that is within `reach`, and the
 * lines that show with what. Edges are level with edges, and middles with middles.
 */
export function pulled({ x, y, w, h }: Box, by: Point, sides: Sides, there: Sticks, reach: Point): { by: Point; lines: Box[] } {
  const side = (start: number, length: number, went: number, [first, last]: readonly [boolean, boolean]) => [start + (first ? went : 0), start + length + (last ? went : 0)] as const
  const [left, right] = side(x, w, by.x, sides.x), [top, bottom] = side(y, h, by.y, sides.y)
  const across = nearest(left, right, sides.x, there.x, reach.x), down = nearest(top, bottom, sides.y, there.y, reach.y)
  const more = { x: across?.by ?? 0, y: down?.by ?? 0 }, lines: Box[] = []
  /** From the first to the last that is level there, and the box itself where it is then. */
  const span = (list: Stick[], at: number, start: number, end: number) => {
    const level = list.filter((line) => Math.abs(line.at - at) < 0.5)
    const from = Math.min(start, ...level.map((line) => line.from))
    return [from, Math.max(end, ...level.map((line) => line.to)) - from] as const
  }
  if (across) {
    const [from, length] = span(there.x, across.at, top + (sides.y[0] ? more.y : 0), bottom + (sides.y[1] ? more.y : 0))
    lines.push({ x: across.at, y: from, w: 0, h: length })
  }
  if (down) {
    const [from, length] = span(there.y, down.at, left + (sides.x[0] ? more.x : 0), right + (sides.x[1] ? more.x : 0))
    lines.push({ x: from, y: down.at, w: length, h: 0 })
  }
  return { by: more, lines }
}
