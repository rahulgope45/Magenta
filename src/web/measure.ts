import type { Drawn } from './generated/Drawn.ts'
import type { Picture } from './generated/Picture.ts'
import { alphaOf, isSolidAt } from './clear.ts'
import { covered } from './covered.ts'
import type { Box } from './drag.ts'
import { bounds } from './group.ts'
import { lines, type Word } from './lines.ts'
import { onPhoto } from './picture.ts'

/** Where everything in the page is. The page must show the design at its own size, from the top left corner. */
export function measure(): Record<string, Drawn> {
  const drawing: Record<string, Drawn> = {}
  for (const el of document.querySelectorAll('[data-id]')) {
    const { x, y, w, h } = boxOf(el), nodes = el.hasAttribute('data-text') ? pieces(el) : []
    drawing[el.getAttribute('data-id')!] = { x, y, w, h, text: nodes.length ? written(el, nodes) : null }
    const { text } = drawing[el.getAttribute('data-id')!]!, over = text && !text.turned ? fronts(el) : []
    if (!text || !over.length) continue
    // As tall as its lines, as `words` in drawing.rs has it.
    const thick = text.lines * parseFloat(getComputedStyle(el).lineHeight)
    text.covered = covered(el.hasAttribute('data-down') ? { x: x + w - thick, y: text.x, w: thick, h: text.w } : { x: text.x, y, w: text.w, h: thick }, (x, y) => over.some((covers) => covers(x, y)))
  }
  return drawing
}

/** For every part of a photo that lies over this layer, whether it is over a point of the page. */
function fronts(el: Element): ((x: number, y: number) => boolean)[] {
  const found: ((x: number, y: number) => boolean)[] = [], context = document.createElement('canvas').getContext('2d')!
  for (let at = el.parentElement?.closest('[data-id]'); at; at = at.parentElement?.closest('[data-id]')) {
    const front = [...at.querySelectorAll<HTMLElement>('.front')].find((one) => one.closest('[data-id]') === at), img = front?.querySelector('img')
    if (!front || !img?.naturalWidth) continue
    const picture = JSON.parse(front.dataset.front!) as Picture, path = new Path2D(picture.front!.path), box = picture.front!.viewBox, alpha = alphaOf(picture.file), { x: left, y: top, width: w, height: h } = front.getBoundingClientRect()
    found.push((x, y) => {
      if (x < left || y < top || x > left + w || y > top + h) return false
      const there = onPhoto(picture, { w: img.naturalWidth, h: img.naturalHeight }, { w, h }, { x: x - left, y: y - top })
      // Where one can see through the photo, the words can be read.
      return context.isPointInPath(path, there.x, there.y) && isSolidAt(alpha, (there.x - box[0]) / box[2], (there.y - box[1]) / box[3])
    })
  }
  return found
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

function written(el: Element, nodes: Text[]): Drawn['text'] {
  const text = nodes.map((node) => node.data).join(''), box = el.getBoundingClientRect(), down = el.hasAttribute('data-down')
  // What is measured of a word is the upright box around it, which says nothing about lines.
  if (el.closest('[data-turned]')) {
    const { x, width } = box
    return { x, w: width, lines: Number(/\S/.test(text)), lastWordAlone: false, turned: true }
  }
  /** The part that is read, and where it starts. A word can start in one and end in another, and only goes on from the last. */
  let on = 0, start = 0
  const at = (index: number, end: boolean): [Text, number] => {
    while (on < nodes.length - 1 && index - start >= nodes[on]!.length + Number(end)) start += nodes[on++]!.length
    return [nodes[on]!, Math.min(index - start, nodes[on]!.length)]
  }
  const range = document.createRange(), words: Word[] = []
  /** From the side where the first line is. */
  const middle = (part: DOMRect) => (down ? box.right - (part.left + part.right) / 2 : (part.top + part.bottom) / 2 - box.top)
  let left = Infinity, right = -Infinity, paragraph = 0, from = 0
  // Word by word, because the spaces at the end of a line stick out and nobody sees them.
  for (const { 0: word, index } of text.matchAll(/\S+/g)) {
    paragraph += text.slice(from, index).split('\n').length - 1
    from = index + word.length
    range.setStart(...at(index, false))
    const begin = on
    range.setEnd(...at(from, true))
    // An upright letter is higher than its cell.
    const cells = nodes.slice(begin, on + 1).flatMap(({ parentElement: cell }) => (cell!.classList.contains('cell') ? [cell!.getBoundingClientRect()] : []))
    const parts = cells.length ? cells : range.getClientRects(), first = parts[0], last = parts[parts.length - 1]
    if (!first || !last) continue
    for (const part of parts) { left = Math.min(left, down ? part.top : part.left); right = Math.max(right, down ? part.bottom : part.right) }
    words.push({ start: middle(first), end: middle(last), paragraph })
  }
  const found = lines(words, parseFloat(getComputedStyle(el).lineHeight))
  return words.length ? { x: left, w: right - left, ...found, turned: false } : { x: 0, w: 0, ...found, turned: false }
}
