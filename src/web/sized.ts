import type { Fill } from './generated/Fill.ts'
import type { Picture } from './generated/Picture.ts'
import type { Node } from './node.ts'
import { alphaOf, isClear, lookAt } from './clear.ts'
import { canBeClear, hole, laid, sheet } from './picture.ts'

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
  const photo = { w: img.naturalWidth, h: img.naturalHeight }, on = there && sheet(picture, photo, frame)
  el.querySelector('.cut path')!.setAttribute('transform', on ? laid(picture.front!, on) : 'scale(0)')
  const under = el.parentElement!.querySelector<HTMLElement>(':scope > .under')
  if (!under) return
  const alpha = alphaOf(picture.file)
  // Once, because one that cannot be read stays unknown.
  if (!alpha && canBeClear(picture)) void lookAt(picture.file).then(() => { if (alphaOf(picture.file) && el.isConnected) outline(el) })
  if (!on || !isClear(alpha)) { under.style.mask = ''; return }
  // As large as the photo and not as the frame, so that it is the same picture while the frame is cropped or resized: a new
  // one is empty for a moment. About a pixel smaller than the part in front, in steps for the same reason.
  const svg = hole(picture.front!.path, laid(picture.front!, { x: 0, y: 0, ...photo }), photo, 2 ** Math.round(Math.log2(photo.w / on.w)))
  under.style.mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${on.x}px ${on.y}px / ${on.w}px ${on.h}px no-repeat`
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
