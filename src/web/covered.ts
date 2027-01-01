import type { Box } from './drag.ts'

/** How far apart the points are that are looked at, in pixels, and how many of them there are at most each way. */
const APART = 5, MOST = 40
type Side = [x: number, y: number, w: number, h: number]

/** The parts of a box that `covers` says yes to, as boxes, with one or more for each row. Good enough to say how much of a word can be read. */
export function covered({ x, y, w, h }: Box, covers: (x: number, y: number) => boolean): Side[] {
  if (!(w > 0 && h > 0)) return []
  const [columns, rows] = [w, h].map((side) => Math.min(MOST, Math.ceil(side / APART))) as [number, number], wide = w / columns, high = h / rows
  const found: Side[] = []
  for (let row = 0; row < rows; row++) {
    for (let from = 0, to = 0; from < columns; from = to + 1) {
      for (to = from; to < columns && covers(x + (to + 0.5) * wide, y + (row + 0.5) * high);) to++
      if (to === from) continue
      const left = x + from * wide, top = y + row * high, long = (to - from) * wide, above = found.find((one) => one[0] === left && one[2] === long && Math.abs(one[1] + one[3] - top) < 1e-6)
      if (above) above[3] += high
      else found.push([left, top, long, high])
    }
  }
  return found
}
