export type Point = { x: number; y: number }
export type Box = { x: number; y: number; w: number; h: number }
/** The side or corner that is dragged: -1 is left or top, 1 is right or bottom. */
export type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1 }

/** Whether the pointer went far enough, on the screen, to mean a drag and not a click. */
export const far = (from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y) >= 3

/** Whole pixels. Adding 0 turns -0 into 0. */
const whole = (n: number) => Math.round(n) + 0
const still = (by: number) => whole(by) === 0

/** The new position. An axis that did not change is left out, so that it is not saved. */
export function moved(start: Point, by: Point): Partial<Point> {
  return { ...(!still(by.x) && { x: whole(start.x + by.x) }), ...(!still(by.y) && { y: whole(start.y + by.y) }) }
}

/** The start and length of one side. */
function side(start: number, length: number, by: number, end: -1 | 0 | 1): { start?: number; length?: number } {
  if (!end || still(by)) return {}
  if (end === 1) return { length: Math.max(1, whole(length + by)) }
  // The far edge stays, so what the start gains the length loses. Without the noise of sums like 0.1 + 0.2.
  const edge = start + length, next = Math.min(whole(start + by), edge - 1)
  return { start: next, length: Math.round((edge - next) * 100) / 100 }
}

export function resized(start: Box, by: Point, handle: Handle): Partial<Box> {
  const across = side(start.x, start.w, by.x, handle.x), down = side(start.y, start.h, by.y, handle.y)
  const box = { x: across.start, w: across.length, y: down.start, h: down.length }
  return Object.fromEntries(Object.entries(box).filter(([, value]) => value !== undefined))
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
