import type { Fill } from './generated/Fill.ts'
import type { Node } from './node.ts'

const isPointed = (fill: Fill | undefined) => typeof fill === 'object' && fill.type === 'linear' && fill.from !== undefined
/** It has a gradient from point to point, which CSS can only draw with the size of the box. */
export const needsSize = (node: Node): boolean => ('fill' in node && isPointed(node.fill)) || ('stroke' in node && isPointed(node.stroke)) || (node.type === 'text' && isPointed(node.color))

/** Writes the size of a layer on it, before it is turned. */
export function size(el: HTMLElement): void {
  const { width, height } = getComputedStyle(el)
  el.style.setProperty('--w', width)
  el.style.setProperty('--h', height)
}

let watching: ResizeObserver | undefined
/** For the `ref` of such a layer. The size is there before it is drawn, and again whenever it changes. */
export function sized(el: HTMLElement | null) {
  if (!el) return
  watching ??= new ResizeObserver((all) => { for (const { target } of all) size(target as HTMLElement) })
  size(el)
  watching.observe(el, { box: 'border-box' })
  return () => watching!.unobserve(el)
}
