import { pieces } from './accents.ts'
import type { Box } from './drag.ts'
import type { Placed, Run } from './svg.ts'
import type { Branch, Tree } from './tree.ts'

/** Where each layer is in the one around it, and each line of text, for an SVG. It takes the turns out of the page, because only an upright box can be measured. */
export function place(tree: Tree, world: HTMLElement): Record<string, Placed> {
  const elements = new Map(Array.from(world.querySelectorAll<HTMLElement>('[data-id]'), (el) => [el.dataset.id!, el]))
  for (const el of elements.values()) el.style.rotate = ''
  const placed: Record<string, Placed> = {}, base = baselines(world)
  const all = (branches: readonly Branch[], around: DOMRect) => {
    for (const { node, children } of branches) {
      const el = elements.get(node.id)
      if (!el) continue
      const own = el.getBoundingClientRect(), box = within(own, around)
      placed[node.id] = node.type === 'text' ? { ...box, ...written(el, own, pieces(node.text, node.accents).map(({ look }) => look), base) } : box
      all(children, own)
    }
  }
  all(tree.roots, world.getBoundingClientRect())
  return placed
}

const within = ({ x, y, width, height }: DOMRect, around: DOMRect): Box => ({ x: x - around.x, y: y - around.y, w: width, h: height })

/** How far below the top of a letter its line is. Tried out once for each font, because WebKit rounds what the font says. */
function baselines(world: HTMLElement): (letters: Element) => number {
  const known = new Map<string, number>()
  return (letters) => {
    const { fontFamily, fontSize, fontWeight, fontStyle } = getComputedStyle(letters), key = [fontFamily, fontSize, fontWeight, fontStyle].join()
    if (!known.has(key)) {
      const line = document.createElement('div'), foot = document.createElement('i'), range = document.createRange()
      Object.assign(line.style, { position: 'absolute', whiteSpace: 'pre', fontFamily, fontSize, fontWeight, fontStyle })
      // Without a height, it stands on the line.
      Object.assign(foot.style, { display: 'inline-block', width: '0', height: '0' })
      line.append('x', foot)
      world.append(line)
      range.selectNodeContents(line.firstChild!)
      known.set(key, foot.getBoundingClientRect().bottom - range.getBoundingClientRect().top)
      line.remove()
    }
    return known.get(key)!
  }
}

function written(el: Element, box: DOMRect, looks: Run['look'][], base: (letters: Element) => number): Pick<Placed, 'runs' | 'letters'> {
  // With a gradient there can be a second copy, and the first one is larger than the text by the size of a letter.
  const cut = el.querySelector(':scope > .letters'), walk = document.createTreeWalker(cut ?? el, NodeFilter.SHOW_TEXT), range = document.createRange(), runs: Run[] = []
  for (let i = 0; walk.nextNode(); i++) {
    const text = walk.currentNode as Text, look = looks[i], down = base(text.parentElement!) - box.top
    let from = 0, run: (Run & { top: number; high: number }) | null = null
    const end = () => { if (run && /\S/.test(run.words)) runs.push({ x: run.x, y: run.y, words: run.words, ...(look && { look }) }); run = null }
    for (const letter of text.data) {
      range.setStart(text, from)
      range.setEnd(text, from += letter.length)
      // An SVG has no tabs, so what comes after one gets a place of its own.
      if (letter === '\n' || letter === '\r' || letter === '\t') { end(); continue }
      const rect = range.getBoundingClientRect(), last = run as (Run & { top: number; high: number }) | null
      if (last && Math.abs(rect.top - last.top) < last.high / 2) {
        last.words += letter
        last.x = Math.min(last.x, rect.left - box.left)
      } else {
        end()
        run = { x: rect.left - box.left, y: rect.top + down, words: letter, top: rect.top, high: rect.height }
      }
    }
    end()
  }
  if (!cut) return { runs }
  const { x, y, w, h } = within(cut.getBoundingClientRect(), box), more = parseFloat(getComputedStyle(cut).fontSize)
  return { runs, letters: { x: x + more, y: y + more, w: w - 2 * more, h: h - 2 * more } }
}
