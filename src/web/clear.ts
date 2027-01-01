import { address } from './picture.ts'

/** How much of the light each pixel of a photo stops, from 0 to 255, in a small copy of it. */
export type Alpha = { w: number; h: number; values: Uint8ClampedArray }

/** The longest side of that copy, in pixels. */
const SMALL = 200
/** What counts as solid, because the small copy is rounded. */
const SOLID = 250

/** Whether one can see through it somewhere. One that could not be looked at counts as solid, as a JPEG is. */
export const isClear = (alpha: Alpha | null | undefined): boolean => alpha?.values.some((value) => value < SOLID) ?? false

/** Whether it hides what is behind it at this place, from 0 to 1 across and down. */
export function isSolidAt(alpha: Alpha | null | undefined, x: number, y: number): boolean {
  if (!alpha) return true
  const at = (part: number, all: number) => Math.min(all - 1, Math.max(0, Math.floor(part * all)))
  return alpha.values[at(y, alpha.h) * alpha.w + at(x, alpha.w)]! >= 128
}

/** By the name of the file, which always has the same photo. */
const known = new Map<string, Alpha>()
export const alphaOf = (file: string): Alpha | undefined => known.get(file)

/** Looks at a photo, so that `alphaOf` knows it. One that cannot be read stays unknown. */
export async function lookAt(file: string): Promise<void> {
  if (known.has(file)) return
  const photo = new Image()
  // Without this, WebKit does not let a page read what it has drawn.
  photo.crossOrigin = 'anonymous'
  photo.src = address(file)
  try {
    await photo.decode()
  } catch {
    return
  }
  const scale = Math.min(1, SMALL / Math.max(photo.naturalWidth, photo.naturalHeight)), w = Math.max(1, Math.round(photo.naturalWidth * scale)), h = Math.max(1, Math.round(photo.naturalHeight * scale))
  const context = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true })!
  context.drawImage(photo, 0, 0, w, h)
  known.set(file, { w, h, values: context.getImageData(0, 0, w, h).data.filter((_, i) => i % 4 === 3) })
}
