export type Point = { x: number; y: number }
export type Box = { x: number; y: number; w: number; h: number }
/** The side or corner that is dragged: -1 is left or top, 1 is right or bottom. */
export type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1 }

/** Whether the pointer went far enough, on the screen, to mean a drag and not a click. */
export const far = (from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y) >= 3

/** Whole pixels. Adding 0 turns -0 into 0. */
const whole = (n: number) => Math.round(n) + 0
const hundredth = (n: number) => Math.round(n * 100) / 100 + 0
const still = (by: number) => whole(by) === 0

/** The new position. An axis that did not change is left out, so that it is not saved. */
export function moved(start: Point, by: Point): Partial<Point> {
  return { ...(!still(by.x) && { x: whole(start.x + by.x) }), ...(!still(by.y) && { y: whole(start.y + by.y) }) }
}

/** The same for layers that are dragged together, each in a frame that is turned by `degrees`. They stay as far apart as they were, also between whole pixels. */
export function together(starts: readonly (Point & { degrees: number })[], by: Point): Partial<Point>[] {
  const went = { x: whole(by.x), y: whole(by.y) }
  return starts.map(({ x, y, degrees }) => {
    const own = around(went, { x: 0, y: 0 }, -degrees), across = hundredth(own.x), down = hundredth(own.y)
    return { ...(across && { x: hundredth(x + across) }), ...(down && { y: hundredth(y + down) }) }
  })
}

/** The start and length of one side. */
function side(start: number, length: number, by: number, end: -1 | 0 | 1): { start?: number; length?: number } {
  if (!end || still(by)) return {}
  if (end === 1) return { length: Math.max(1, whole(length + by)) }
  // The far edge stays, so what the start gains the length loses. Without the noise of sums like 0.1 + 0.2.
  const edge = start + length, next = Math.min(whole(start + by), edge - 1)
  return { start: next, length: Math.round((edge - next) * 100) / 100 }
}

/** A point turned around another one, clockwise in degrees. */
export function around({ x, y }: Point, middle: Point, degrees: number): Point {
  const angle = degrees * Math.PI / 180, [cos, sin] = [Math.cos(angle), Math.sin(angle)], dx = x - middle.x, dy = y - middle.y
  return { x: middle.x + dx * cos - dy * sin, y: middle.y + dx * sin + dy * cos }
}

/**
 * The new box. `by` is how far the pointer went along the sides of the layer, which is itself turned by `degrees`.
 * `drawn` is how large it is by now, because the side that is not dragged can change too: a narrower text gets higher.
 */
export function resized(start: Box, by: Point, handle: Handle, degrees = 0, drawn?: { w: number; h: number }): Partial<Box> {
  // Where a turned layer starts is seldom a whole pixel, and its size should be.
  const from = degrees ? { ...start, x: 0, y: 0 } : start
  const across = side(from.x, start.w, by.x, handle.x), down = side(from.y, start.h, by.y, handle.y)
  const box = { x: across.start, w: across.length, y: down.start, h: down.length }
  const changed = Object.fromEntries(Object.entries(box).filter(([, value]) => value !== undefined)) as Partial<Box>
  if (!degrees || !Object.keys(changed).length) return changed
  // It turns around its middle, which has moved. So the other corner would move too, unless the layer goes back by that much.
  const next = { ...from, ...drawn, ...changed }, off = { x: start.w / 2 - next.x - next.w / 2, y: start.h / 2 - next.y - next.h / 2 }
  const back = around(off, { x: 0, y: 0 }, degrees)
  return { ...changed, x: hundredth(start.x + next.x + off.x - back.x), y: hundredth(start.y + next.y + off.y - back.y) }
}

/** So close to a straight or diagonal line, in degrees, that this is what was meant. */
export const NEAR = 3

/** The new rotation of a layer whose corner is dragged around its middle. */
export function turned(start: number, middle: Point, from: Point, to: Point): number {
  const angle = ({ x, y }: Point) => Math.atan2(y - middle.y, x - middle.x) * 180 / Math.PI
  const exact = start + angle(to) - angle(from), straight = Math.round(exact / 45) * 45
  const whole = Math.abs(exact - straight) <= NEAR ? straight : Math.round(exact)
  // From -179 to 180.
  return 180 - (((180 - whole) % 360) + 360) % 360
}

/** Where the two ends of a line are, the left one of a line that lies flat first. */
export const tips = ({ x, y, w, h }: Box, degrees: number): [Point, Point] => {
  const middle = { x: x + w / 2, y: y + h / 2 }
  return [around({ x, y: middle.y }, middle, degrees), around({ x: x + w, y: middle.y }, middle, degrees)]
}

/**
 * The line between an end that stays and one that is dragged: `end` is -1 for the left one of a line that lies flat, and
 * 1 for the right one. `straight` turns it to the nearest straight or diagonal line. A line turns around its middle.
 */
export function between(from: Point, to: Point, thick: number, end: -1 | 1, straight = false): { x: number; y: number; w: number; rotation: number } {
  const dx = to.x - from.x, dy = to.y - from.y, exact = Math.atan2(dy, dx) * 180 / Math.PI
  const angle = straight ? Math.round(exact / 45) * 45 : exact, turn = angle * Math.PI / 180
  // As far along that line as the pointer went.
  const w = Math.max(1, hundredth(dx * Math.cos(turn) + dy * Math.sin(turn)))
  const middle = { x: from.x + Math.cos(turn) * w / 2, y: from.y + Math.sin(turn) * w / 2 }, rotation = hundredth(end === 1 ? angle : angle > 0 ? angle - 180 : angle + 180)
  return { x: hundredth(middle.x - w / 2), y: hundredth(middle.y - thick / 2), w, rotation: rotation === -180 ? 180 : rotation }
}

/** The place among the siblings, without the dragged one, as the operation `move` counts it. */
export const dropIndex = (siblings: Box[], at: Point, layout: 'row' | 'column') =>
  siblings.filter((s) => (layout === 'row' ? s.x + s.w / 2 < at.x : s.y + s.h / 2 < at.y)).length

/** The line in front of that place: halfway the gap, or at the outer edge of the first or last. */
export function dropLine(siblings: Box[], index: number, layout: 'row' | 'column'): Box {
  const before = siblings[index - 1], after = siblings[index], first = before ?? after
  if (!first) return { x: 0, y: 0, w: 0, h: 0 }
  const along = (end: (s: Box) => number, start: (s: Box) => number) =>
    before && after ? (end(before) + start(after)) / 2 : before ? end(before) : start(first)
  const x = Math.min(...siblings.map((s) => s.x)), y = Math.min(...siblings.map((s) => s.y))
  if (layout === 'row') return { x: along((s) => s.x + s.w, (s) => s.x), y, w: 0, h: Math.max(...siblings.map((s) => s.y + s.h)) - y }
  return { x, y: along((s) => s.y + s.h, (s) => s.y), w: Math.max(...siblings.map((s) => s.x + s.w)) - x, h: 0 }
}
