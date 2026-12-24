import type { Drawn } from './generated/Drawn.ts'
import { lines, type Word } from './lines.ts'

/** Where everything in the page is. The page must show the design at its own size, from the top left corner. */
export function measure(): Record<string, Drawn> {
  const drawing: Record<string, Drawn> = {}
  for (const el of document.querySelectorAll('[data-id]')) {
    const { x, y, width: w, height: h } = el.getBoundingClientRect(), node = (el.querySelector(':scope > .letters') ?? el).firstChild
    drawing[el.getAttribute('data-id')!] = { x, y, w, h, text: node instanceof Text ? written(el, node, y) : null }
  }
  return drawing
}

function written(el: Element, node: Text, top: number): Drawn['text'] {
  // What is measured of a word is the upright box around it, which says nothing about lines.
  if (el.closest('[data-turned]')) {
    const { x, width } = el.getBoundingClientRect()
    return { x, w: width, lines: Number(/\S/.test(node.data)), lastWordAlone: false, turned: true }
  }
  const range = document.createRange(), words: Word[] = []
  let left = Infinity, right = -Infinity, paragraph = 0, from = 0
  // Word by word, because the spaces at the end of a line stick out and nobody sees them.
  for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
    paragraph += node.data.slice(from, index).split('\n').length - 1
    from = index + word.length
    range.setStart(node, index)
    range.setEnd(node, from)
    const parts = range.getClientRects(), first = parts[0], last = parts[parts.length - 1]
    if (!first || !last) continue
    for (const part of parts) { left = Math.min(left, part.left); right = Math.max(right, part.right) }
    words.push({ start: (first.top + first.bottom) / 2 - top, end: (last.top + last.bottom) / 2 - top, paragraph })
  }
  const found = lines(words, parseFloat(getComputedStyle(el).lineHeight))
  return words.length ? { x: left, w: right - left, ...found, turned: false } : { x: 0, w: 0, ...found, turned: false }
}
