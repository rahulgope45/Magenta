import type { Box } from './drag.ts'

/** A layer as it is painted, with how far its soft edge and shadows go. */
export type Painted = { box: Box; glass: number }

const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
export const grown = ({ x, y, w, h }: Box, by: number): Box => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by })

/** Each takes about 0.1 s, and a look has 10 s. What is above so much glass can hardly be seen through it. */
const MOST = 40

/** One picture of what is behind some layers of glass, and what is over any of them and must not be in it. */
export type Round = { glass: number[]; hide: number[] }

/**
 * The pictures it takes to see what is behind every layer of glass, in the order they have to be taken. Layers share one
 * unless one of them is behind the other, or something is behind one of them and over another. `layers` are in the order
 * of painting. Glass outside `seen` is left out.
 */
export function rounds(layers: Painted[], seen: Box): Round[] {
  const found: { glass: number[]; behind: Set<number>; over: Set<number> }[] = [], round = new Map<number, number>()
  layers.forEach(({ box, glass }, i) => {
    if (!glass || !meet(box, seen)) return
    const sees = grown(box, 2 * glass), near = layers.flatMap((other, at) => (meet(other.box, sees) ? [at] : []))
    const behind = near.filter((at) => at < i), over = near.filter((at) => at >= i)
    // After the glass behind it, which has to be frosted by then.
    let at = 1 + Math.max(-1, ...behind.map((other) => round.get(other) ?? -1))
    while (at < MOST - 1 && found[at] && (behind.some((b) => found[at]!.over.has(b)) || over.some((o) => found[at]!.behind.has(o)))) at++
    at = Math.min(at, MOST - 1)
    const mine = found[at] ??= { glass: [], behind: new Set(), over: new Set() }
    mine.glass.push(i)
    for (const b of behind) mine.behind.add(b)
    for (const o of over) mine.over.add(o)
    round.set(i, at)
  })
  return found.map(({ glass, over }) => ({ glass, hide: [...over] }))
}

/** How many times smaller a picture can be without anyone seeing it, once it is blurred by this many of its pixels. */
export const shrink = (blur: number) => Math.min(4, Math.max(1, Math.floor(blur / 2)))

/** Averages each pixel with those up to `reach` before and after it, along one line. The ends go on with their own color. */
function smear(from: Uint8ClampedArray, to: Uint8ClampedArray, start: number, step: number, length: number, reach: number) {
  const at = (i: number) => from[start + Math.min(length - 1, Math.max(0, i)) * step]!
  let sum = 0
  for (let i = -reach; i <= reach; i++) sum += at(i)
  for (let i = 0; i < length; i++) {
    to[start + i * step] = Math.round(sum / (2 * reach + 1))
    sum += at(i + reach + 1) - at(i - reach)
  }
}

/** Blurs a picture as `blur()` in CSS does, with three averages that together are nearly a Gaussian. By hand, because WebKit does not finish a picture with some forty blurred canvases. */
export function blurred(pixels: Uint8ClampedArray, width: number, blur: number): Uint8ClampedArray<ArrayBuffer> {
  const height = pixels.length / 4 / width
  let now = new Uint8ClampedArray(pixels), next = new Uint8ClampedArray(pixels)
  // Three averages of this width spread as far as a Gaussian of `blur`. Their widths are odd, so the last ones differ.
  const wide = Math.sqrt(4 * blur ** 2 + 1), low = Math.floor((wide - 1) / 2), short = 3 * (2 * low + 1) ** 2, step = 8 * (low + 1)
  const longer = Math.round((12 * blur ** 2 + 3 - short) / step)
  for (const reach of [0, 1, 2].map((i) => (i < longer ? low + 1 : low))) {
    if (!reach) continue
    for (const across of [true, false]) {
      const [lines, length, line, along] = across ? [height, width, width * 4, 4] : [width, height, 4, width * 4]
      for (let i = 0; i < lines; i++) for (let part = 0; part < 4; part++) smear(now, next, i * line + part, along, length, reach);
      [now, next] = [next, now]
    }
  }
  return now
}

/** Pixels as a canvas wants them. In what WebKit draws, the colors are multiplied by the opacity, which is also right to blur them. */
export function clear(pixels: Uint8ClampedArray<ArrayBuffer>): Uint8ClampedArray<ArrayBuffer> {
  for (let i = 0; i < pixels.length; i += 4) {
    const opacity = pixels[i + 3]!
    if (opacity && opacity < 255) for (let part = i; part < i + 3; part++) pixels[part] = pixels[part]! * 255 / opacity
  }
  return pixels
}
