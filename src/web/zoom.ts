import type { Box, Point } from './drag.ts'

/** Where the canvas is: what is at its top left corner, on the screen, and how large everything is. */
export type Lens = { x: number; y: number; zoom: number }
/** What the zoom menu and its keys do. A number is that size. */
export type Zoom = 'in' | 'out' | 'full' | 'all' | 'selection' | number

/** As far as the canvas zooms out and in. */
export const SMALLEST = 0.05, LARGEST = 32
/** Nothing is shown larger than this unless the user asks for it. */
const ENOUGH = 8
/** How far what is shown stays from the edges of the canvas, and how much the tools take at the bottom. */
export const EDGE = 40, TOOLS = 60
const STEPS = [SMALLEST, 0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16, LARGEST]

type Key = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>
export function zoomFor({ key, code, ctrlKey, metaKey, shiftKey, altKey }: Key): Zoom | null {
  if (altKey) return null
  // The place of the digit, because with Shift each keyboard has another sign there.
  if (!ctrlKey && !metaKey) return !shiftKey ? null : code === 'Digit1' ? 'all' : code === 'Digit2' ? 'selection' : null
  if (key === '+' || key === '=') return 'in'
  if (key === '-' || key === '_') return 'out'
  return key === '0' || (code === 'Digit0' && !shiftKey) ? 'full' : null
}

/** The next round size. */
export function next(zoom: number, to: 'in' | 'out'): number {
  // After zooming with the wheel it can be 99.99%.
  return to === 'in' ? STEPS.find((step) => step > zoom * 1.001) ?? LARGEST : STEPS.findLast((step) => step < zoom * 0.999) ?? SMALLEST
}

/** Another size, with this point of the canvas where it is on the screen. */
export function zoomedTo(view: Lens, to: number, at: Point): Lens {
  const zoom = Math.min(LARGEST, Math.max(SMALLEST, to)), k = zoom / view.zoom
  return { zoom, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k }
}

/** Shows all of these boxes, as large as they can be. `most` is how large at most. */
export function fitting(boxes: readonly Box[], canvas: { w: number; h: number }, most = ENOUGH): Lens | null {
  if (!boxes.length) return null
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y))
  const w = Math.max(1, Math.max(...boxes.map((b) => b.x + b.w)) - x), h = Math.max(1, Math.max(...boxes.map((b) => b.y + b.h)) - y)
  const zoom = Math.max(SMALLEST, Math.min(most, (canvas.w - 2 * EDGE) / w, (canvas.h - TOOLS - 2 * EDGE) / h))
  return { zoom, x: canvas.w / 2 - (x + w / 2) * zoom, y: (canvas.h - TOOLS) / 2 - (y + h / 2) * zoom }
}
