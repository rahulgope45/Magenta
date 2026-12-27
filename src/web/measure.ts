import type { Drawn } from './generated/Drawn.ts'
import type { Box } from './drag.ts'
import { bounds } from './group.ts'
import { lines, type Word } from './lines.ts'

/** Where everything in the page is. The page must show the design at its own size, from the top left corner. */
export function measure(): Record<string, Drawn> {
  const drawing: Record<string, Drawn> = {}
  for (const el of document.querySelectorAll('[data-id]')) {
    const { x, y, w, h } = boxOf(el), nodes = el.hasAttribute('data-text') ? pieces(el) : []
    drawing[el.getAttribute('data-id')!] = { x, y, w, h, text: nodes.length ? written(el, nodes, y) : null }
  }
  return drawing
}

/** Of a group, the box around what is in it: the one it has can be off, because an agent does not know how large a text is. */
export function boxOf(el: Element): Box {
  const inside = el.hasAttribute('data-group') ? [...el.querySelectorAll('[data-id]')].filter((one) => one.parentElement!.closest('[data-id]') === el) : []
  if (inside.length) return bounds(inside.map((one) => ({ ...boxOf(one), rotation: 0, middle: { x: 0, y: 0 } })))!
  const { x, y, width: w, height: h } = el.getBoundingClientRect()
  return { x, y, w, h }
}

/** The parts of a text, which has more than one when some of its words look different. */
function pieces(el: Element): Text[] {
  // With a gradient there can be a second copy.
  const walk = document.createTreeWalker(el.querySelector(':scope > .letters') ?? el, NodeFilter.SHOW_TEXT), found: Text[] = []
  while (walk.nextNode()) found.push(walk.currentNode as Text)
  return found
}

function written(el: Element, nodes: Text[], top: number): Drawn['text'] {
  const text = nodes.map((node) => node.data).join('')
  // What is measured of a word is the upright box around it, which says nothing about lines.
  if (el.closest('[data-turned]')) {
    const { x, width } = el.getBoundingClientRect()
    return { x, w: width, lines: Number(/\S/.test(text)), lastWordAlone: false, turned: true }
  }
  /** Where a letter is. A word can start in one part and end in another. */
  const at = (index: number, end: boolean): [Text, number] => {
    for (const node of nodes) {
      if (end ? index <= node.length : index < node.length) return [node, index]
      index -= node.length
    }
    const last = nodes.at(-1)!
    return [last, last.length]
  }
  const range = document.createRange(), words: Word[] = []
  let left = Infinity, right = -Infinity, paragraph = 0, from = 0
  // Word by word, because the spaces at the end of a line stick out and nobody sees them.
  for (const { 0: word, index } of text.matchAll(/\S+/g)) {
    paragraph += text.slice(from, index).split('\n').length - 1
    from = index + word.length
    range.setStart(...at(index, false))
    range.setEnd(...at(from, true))
    const parts = range.getClientRects(), first = parts[0], last = parts[parts.length - 1]
    if (!first || !last) continue
    for (const part of parts) { left = Math.min(left, part.left); right = Math.max(right, part.right) }
    words.push({ start: (first.top + first.bottom) / 2 - top, end: (last.top + last.bottom) / 2 - top, paragraph })
  }
  const found = lines(words, parseFloat(getComputedStyle(el).lineHeight))
  return words.length ? { x: left, w: right - left, ...found, turned: false } : { x: 0, w: 0, ...found, turned: false }
}
