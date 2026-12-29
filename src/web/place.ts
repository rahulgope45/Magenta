import { pieces } from './accents.ts'
import type { Box } from './drag.ts'
import { middle, reach } from './group.ts'
import type { Placed, Run } from './svg.ts'
import { resolve } from './token.ts'
import { stacked } from './upright.ts'
import type { Branch, Sides, Tree } from './tree.ts'
import type { VectorNode } from './node.ts'

/** Where each layer is in the one around it, and each line of text, for a file or an agent. It takes the turns out of the page for a moment, because only an upright box can be measured. */
export function place(tree: Tree, world: HTMLElement): Record<string, Placed> {
  const elements = new Map(Array.from(world.querySelectorAll<HTMLElement>('[data-id]'), (el) => [el.dataset.id!, el]))
  const turns = new Map(Array.from(elements.values(), (el) => [el, el.style.rotate]))
  for (const el of turns.keys()) el.style.rotate = ''
  const placed: Record<string, Placed> = {}, base = baselines(world)
  const all = (branches: readonly Branch[], around: DOMRect) => {
    for (const { node, children } of branches) {
      const el = elements.get(node.id)
      if (!el) continue
      const own = el.getBoundingClientRect(), box = within(own, around)
      placed[node.id] = node.type === 'text' ? { ...box, ...written(el, own, (node.direction === 'upright' ? stacked(node.text, node.accents).flat() : pieces(node.text, node.accents)).map(({ look }) => look), base) }
        : node.type === 'vector' ? { ...box, ink: drawn(el.querySelector('path')!, node.viewBox, box, node.stroke === undefined ? 0 : resolve(tree.tokens, node.strokeWidth) as number, node.strokeCap) } : box
      all(children, own)
      if (node.type === 'group') placed[node.id]!.reach = reach(children.flatMap(({ node: child }) => {
        const at = placed[child.id]
        return at ? [{ ...at, ...at.reach, rotation: child.rotation, middle: middle(at) }] : []
      }))
    }
  }
  all(tree.roots, world.getBoundingClientRect())
  for (const [el, turn] of turns) el.style.rotate = turn
  return placed
}

/** The most pixels along a side of the picture in which the edge of a stroke is looked for, and how many there are for each of the layer. */
const LARGEST = 512, FINE = 8
/** As much as the color of a pixel can be off, out of 255. */
const FAINT = 8

/** How far a path and its stroke reach outside the box of their layer. */
function drawn(path: SVGPathElement, [left, top, wide, high]: readonly number[], { w, h }: Box, thick: number, cap: VectorNode['strokeCap']): Sides {
  const scale = Math.min(w / wide!, h / high!), shape = path.getBBox(), room = [(w - wide! * scale) / 2, (h - high! * scale) / 2] as const
  const outside = (l: number, t: number, r: number, b: number) => [(left! - l) * scale - room[0], (top! - t) * scale - room[1], (r - left! - wide!) * scale - room[0], (b - top! - high!) * scale - room[1]].map((side) => Math.max(0, side)) as Sides
  // A corner of a stroke sticks out up to four times as far as its side.
  const most = 2 * thick, l = shape.x - most, t = shape.y - most, across = shape.width + 2 * most, down = shape.height + 2 * most, far = outside(l, t, l + across, t + down)
  if (!thick || !scale || far.every((side) => !side)) return far
  // How far is only known once it is drawn. The pixels start at the box, so that a stroke along its edge does not touch the next one.
  const fine = Math.min(FINE * scale, LARGEST / Math.max(across, down)), x = Math.floor((l - left!) * fine), y = Math.floor((t - top!) * fine)
  const width = Math.ceil(across * fine) + 2, height = Math.ceil(down * fine) + 2, canvas = Object.assign(document.createElement('canvas'), { width, height }), context = canvas.getContext('2d', { willReadFrequently: true })!
  context.setTransform(fine, 0, 0, fine, -left! * fine - x, -top! * fine - y)
  context.lineWidth = thick
  // As SVG has it. A canvas goes on longer with sharp corners.
  context.miterLimit = 4
  context.lineCap = cap
  if (cap === 'round') context.lineJoin = 'round'
  context.stroke(new Path2D(path.getAttribute('d')!))
  const box = inked(context.getImageData(0, 0, width, height))
  if (!box) return [0, 0, 0, 0]
  const [x1, y1, x2, y2] = box
  return outside(left! + (x1 + x) / fine, top! + (y1 + y) / fine, left! + (x2 + x) / fine, top! + (y2 + y) / fine)
}

const within = ({ x, y, width, height }: DOMRect, around: DOMRect): Box => ({ x: x - around.x, y: y - around.y, w: width, h: height })

/** How far below the top of a letter its line is, or to the left of it for letters on their side. Tried out once for each font, because WebKit rounds what the font says. */
function baselines(world: HTMLElement): (letters: Element) => number {
  const known = new Map<string, number>()
  return (letters) => {
    const { fontFamily, fontSize, fontWeight, fontStyle, writingMode, textOrientation } = getComputedStyle(letters), key = [fontFamily, fontSize, fontWeight, fontStyle, writingMode].join()
    if (!known.has(key)) {
      const line = document.createElement('div'), foot = document.createElement('i'), range = document.createRange()
      Object.assign(line.style, { position: 'absolute', whiteSpace: 'pre', fontFamily, fontSize, fontWeight, fontStyle, writingMode, textOrientation })
      // Without a height, it stands on the line.
      Object.assign(foot.style, { display: 'inline-block', width: '0', height: '0' })
      line.append('x', foot)
      world.append(line)
      range.selectNodeContents(line.firstChild!)
      const on = foot.getBoundingClientRect(), x = range.getBoundingClientRect()
      known.set(key, writingMode === 'horizontal-tb' ? on.bottom - x.top : x.right - on.left)
      line.remove()
    }
    return known.get(key)!
  }
}

/** Only to measure letters. */
const pen = document.createElement('canvas').getContext('2d')!

/** From this size on, a letter is drawn to see where it is: WebKit only says so roughly, and nothing of the empty strips beside it. */
const LARGE = 40
/** How large a letter is drawn for that. */
const SAMPLE = 256
/** Where the ink of a letter is, by the letter and its font: from its start, above its line, behind its end and below its line. In parts of its size. */
const known = new Map<string, Sides | null>()

function inkOf(letter: string, font: (size: string) => string): Sides | null {
  const key = letter + font('')
  if (!known.has(key)) {
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true })!
    context.font = font(`${SAMPLE}px`)
    // With room for what sticks out, such as the tail of an italic f.
    const wide = context.measureText(letter).width, room = SAMPLE / 2, width = Math.ceil(Math.min(wide, 4 * SAMPLE)) + 2 * room, line = Math.round(1.5 * SAMPLE), height = line + SAMPLE
    Object.assign(canvas, { width, height })
    context.font = font(`${SAMPLE}px`)
    context.fillText(letter, room, line)
    const box = inked(context.getImageData(0, 0, width, height))
    known.set(key, box && [(box[0] - room) / SAMPLE, (line - box[1]) / SAMPLE, (box[2] - room - wide) / SAMPLE, (box[3] - line) / SAMPLE])
  }
  return known.get(key)!
}

/** The left, top, right and bottom of what is drawn on a canvas. */
function inked({ data, width, height }: ImageData): Sides | null {
  let [x1, y1, x2, y2] = [width, height, 0, 0]
  for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
    if (data[(row * width + column) * 4 + 3]! <= FAINT) continue
    x1 = Math.min(x1, column); x2 = Math.max(x2, column + 1); y1 = Math.min(y1, row); y2 = Math.max(y2, row + 1)
  }
  return x2 > x1 ? [x1, y1, x2, y2] : null
}

/** Where the ink of a line of large text is: from its start, above its line, behind its end and below its line. Not known for letters that go from right to left. */
function inkOfLine(words: string, font: (size: string) => string, size: number): Sides | null {
  if (size < LARGE || /[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(words)) return null
  const letters = [...words].filter((letter) => /\S/.test(letter)), all = [...new Set(letters)].flatMap((letter) => inkOf(letter, font) ?? [])
  const first = inkOf(letters[0]!, font), last = inkOf(letters.at(-1)!, font), side = (at: number) => Math.max(...all.filter((_, i) => i % 4 === at))
  return first && last && [first[0] * size, side(1) * size, last[2] * size, side(3) * size]
}

/** Letters on their side are measured as if the text was turned back, from its top right corner. */
function written(el: HTMLElement, box: DOMRect, looks: Run['look'][], base: (letters: Element) => number): Pick<Placed, 'runs' | 'letters' | 'ink' | 'seen'> {
  // With a gradient there can be a second copy, and the first one is larger than the text by the size of a letter.
  const cut = el.querySelector(':scope > .letters'), walk = document.createTreeWalker(cut ?? el, NodeFilter.SHOW_TEXT), range = document.createRange(), runs: Run[] = [], ink: Sides = [0, 0, 0, 0]
  const turned = el.dataset.down === 'turned', wide = turned ? box.height : box.width, high = turned ? box.width : box.height
  const upright = ({ left, top, right, bottom, width, height }: DOMRect) => (turned ? { left: top - box.top, right: bottom - box.top, top: box.right - right, height: width } : { left: left - box.left, right: right - box.left, top: top - box.top, height })
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; walk.nextNode(); i++) {
    const text = walk.currentNode as Text, look = looks[i], down = base(text.parentElement!)
    const { fontStyle, fontWeight, fontSize, fontFamily, letterSpacing } = getComputedStyle(text.parentElement!)
    const font = (size: string) => `${fontStyle} ${fontWeight} ${size} ${fontFamily}`
    pen.font = font(fontSize)
    type Line = { words: string; start: number; top: number; high: number }
    let from = 0, run: Line | null = null
    const end = (to: number) => {
      const line = run
      run = null
      if (!line || !/\S/.test(line.words)) return
      // All of it at once: WebKit rounds where a part of a line begins, and not where the line does.
      range.setStart(text, line.start)
      // Without the spaces at the end of a line, which stick out and nobody sees.
      const seen = line.words.trimEnd()
      range.setEnd(text, to - line.words.length + seen.length)
      const { left: x, right } = upright(range.getBoundingClientRect()), y = line.top + down
      runs.push({ x, y, words: line.words, ...(look && { look }) })
      const { width, actualBoundingBoxLeft, actualBoundingBoxRight, actualBoundingBoxAscent, actualBoundingBoxDescent } = pen.measureText(seen)
      const end = right - (parseFloat(letterSpacing) || 0), outside = [actualBoundingBoxLeft - x, actualBoundingBoxAscent - y, end - wide + actualBoundingBoxRight - width, y + actualBoundingBoxDescent - high]
      outside.forEach((side, at) => { ink[at] = Math.max(ink[at]!, side) })
      const [before, up, after, low] = inkOfLine(seen, font, parseFloat(fontSize)) ?? [-actualBoundingBoxLeft, actualBoundingBoxAscent, actualBoundingBoxRight - width, actualBoundingBoxDescent]
      x1 = Math.min(x1, x + before); y1 = Math.min(y1, y - up); x2 = Math.max(x2, end + after); y2 = Math.max(y2, y + low)
    }
    for (const letter of text.data) {
      const start = from
      from += letter.length
      // An SVG has no tabs, so what comes after one gets a place of its own.
      if (letter === '\n' || letter === '\r' || letter === '\t') { end(start); continue }
      range.setStart(text, start)
      range.setEnd(text, from)
      const { top, height } = upright(range.getBoundingClientRect()), last = run as Line | null
      if (last && Math.abs(top - last.top) < last.high / 2) last.words += letter
      else {
        end(start)
        run = { words: letter, start, top, high: height }
      }
    }
    end(from)
  }
  if (turned) ink.unshift(ink.pop()!)
  const seen = runs[0] && (turned ? { x: box.width - y2, y: x1, w: y2 - y1, h: x2 - x1 } : { x: x1, y: y1, w: x2 - x1, h: y2 - y1, baseline: runs[0].y })
  if (!cut) return { runs, ink, seen }
  const { x, y, w, h } = within(cut.getBoundingClientRect(), box), more = parseFloat(getComputedStyle(cut).fontSize)
  return { runs, ink, seen, letters: { x: x + more, y: y + more, w: w - 2 * more, h: h - 2 * more } }
}
