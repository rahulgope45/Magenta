import type { Fill } from './generated/Fill.ts'
import type { Picture } from './generated/Picture.ts'
import type { Node } from './node.ts'
import { hole, laid, sheet, SHIFTS } from './picture.ts'

const isPointed = (fill: Fill | undefined) => typeof fill === 'object' && fill.type === 'linear' && fill.from !== undefined
/** It has a gradient from point to point, which CSS can only draw with the size of the box. */
export const needsSize = (node: Node): boolean => ('fill' in node && isPointed(node.fill)) || ('stroke' in node && isPointed(node.stroke)) || (node.type === 'text' && isPointed(node.color))

/** Writes the size of what is painted on it, before it is turned. Around the letters of a text there is room for those that reach outside. */
export function size(el: HTMLElement): void {
  const { width, height, fontSize } = getComputedStyle(el), room = el.classList.contains('letters') ? 2 * parseFloat(fontSize) : 0
  el.style.setProperty('--w', `${parseFloat(width) - room}px`)
  el.style.setProperty('--h', `${parseFloat(height) - room}px`)
}

/** Puts the outline of what is in front where that part of the photo is. Before the photo is there, nothing is in front. */
export function outline(el: HTMLElement): void {
  const img = el.querySelector<HTMLImageElement>('.photo img')!, { width, height } = getComputedStyle(el), frame = { w: parseFloat(width), h: parseFloat(height) }
  // In the page and not in a variable, because the hidden window copies it.
  const picture = JSON.parse(el.dataset.front!) as Picture, there = img.naturalWidth > 0 && frame.w > 0 && frame.h > 0
  const [front, ...holes] = el.querySelectorAll('.cut path'), place = there && laid(picture.front!, sheet(picture, { w: img.naturalWidth, h: img.naturalHeight }, frame))
  front!.setAttribute('transform', place || 'scale(0)')
  for (const [i, path] of holes.entries()) {
    path.setAttribute('d', place ? hole(picture)! : 'M-1e5 -1e5H1e5V1e5H-1e5Z')
    path.setAttribute('transform', place ? `translate(${SHIFTS[i]!.join(' ')}) ${place}` : '')
  }
}

const measure = (el: HTMLElement) => (el.dataset.front ? outline : size)(el)
let watching: ResizeObserver | undefined
/** For the `ref` of what has such a gradient, or a part of a photo in front. The size is there before it is drawn, and again whenever it changes. */
export function sized(el: HTMLElement | null) {
  if (!el) return
  watching ??= new ResizeObserver((all) => { for (const { target } of all) measure(target as HTMLElement) })
  measure(el)
  watching.observe(el, { box: 'border-box' })
  return () => watching!.unobserve(el)
}
