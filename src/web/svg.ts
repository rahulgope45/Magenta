import type { Look } from './accents.ts'
import { points } from './arrow.ts'
import type { Box } from './drag.ts'
import { freeId } from './draw.ts'
import type { Fill } from './generated/Fill.ts'
import type { Picture } from './generated/Picture.ts'
import { TILE } from './grain.ts'
import { laid, sheet, SHIFTS } from './picture.ts'
import { axis, even } from './gradient.ts'
import { bounds } from './group.ts'
import { letters, resolve } from './token.ts'
import { isEastAsian } from './upright.ts'
import { beyond, type Branch, type Sides, type Tree } from './tree.ts'
import type { Letters } from './generated/Letters.ts'
import type { Node } from './node.ts'

// Writes a design as an SVG that other programs can edit: a rectangle is a rectangle, and a text is a text. Only the window
// knows where things are, so look.tsx measures them first.

/** Words of a text that are next to each other and look the same. `y` is the line they stand on. Of letters on their side, as if the text was turned back, from its top right corner. */
export type Run = { x: number; y: number; words: string; look?: Look }
/** Where a layer is in the one around it, before it is turned. `letters` is what a gradient of a text belongs to, `ink` is how far letters or lines reach outside the box, `seen` is around the letters themselves, and `reach` is how large a group is with what is in it, because its own size can be off. */
export type Placed = Box & { runs?: Run[]; letters?: Box; ink?: Sides; seen?: Letters; reach?: { w: number; h: number } | null }
/** A picture as a `data:` address, and how large it is. */
export type Photo = { data: string; w: number; h: number; /** The frames in which one can see through the part of it that is in front. */ clear?: ReadonlySet<string> }

type Of<Type extends Node['type']> = Extract<Node, { type: Type }>
type Attributes = Record<string, string | number | undefined>
type Element = { tag: string; attributes: Attributes; inside: Element[] | string }

const rounded = (n: number) => String(Math.round(n * 1000) / 1000 + 0)
/** What XML does not allow, not even written in another way. Half of an emoji is in it too. */
const FORBIDDEN = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu
const escaped = (text: string) => text.replace(FORBIDDEN, '').replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]!)
const make = (tag: string, attributes: Attributes = {}, inside: Element[] | string = []): Element => ({ tag, attributes, inside })

function write({ tag, attributes, inside }: Element, depth = 0): string {
  const all = Object.entries(attributes).flatMap(([name, value]) => (value === undefined ? [] : [` ${name}="${typeof value === 'number' ? rounded(value) : escaped(value)}"`]))
  const start = `<${tag}${all.join('')}`, indent = '  '.repeat(depth)
  if (typeof inside === 'string') return `${indent}${start}>${inside}</${tag}>`
  return inside.length ? [`${indent}${start}>`, ...inside.map((one) => write(one, depth + 1)), `${indent}</${tag}>`].join('\n') : `${indent}${start}/>`
}

/** What changes how all of an element is drawn. */
const WHOLE = ['transform', 'opacity', 'filter', 'style'] as const
/** Elements as one: a group, or the element itself if it is alone and nothing gets in the way of the order in which SVG does things. */
function together(attributes: Attributes, inside: Element[]): Element[] {
  const [only, ...rest] = inside
  if (!only) return []
  const own = only.attributes, free = WHOLE.every((name) => own[name] === undefined) && !(own['clip-path'] && (attributes.filter || attributes['clip-path']))
  return [!rest.length && free && !own.id ? { ...only, attributes: { ...attributes, ...own } } : make('g', attributes, inside)]
}

/** Not rounded to a number of decimals: something large can be made a thousand times smaller. */
const scaled = (...by: number[]) => `scale(${by.map((n) => String(Number(n.toPrecision(8)))).join(' ')})`
const translate = (x: number, y: number) => (x || y ? [`translate(${rounded(x)} ${rounded(y)})`] : [])
const listed = (steps: string[]) => steps.join(' ') || undefined

/** The outline of a box with round corners, or of an ellipse. */
function outline(x: number, y: number, w: number, h: number, rx: number, ry: number): string {
  const n = rounded, arc = (dx: number, dy: number) => (rx ? `a${n(rx)} ${n(ry)} 0 0 1 ${n(dx)} ${n(dy)}` : '')
  return `M${n(x + rx)} ${n(y)}h${n(w - 2 * rx)}${arc(rx, ry)}v${n(h - 2 * ry)}${arc(-rx, ry)}h${n(2 * rx - w)}${arc(-rx, -ry)}v${n(2 * ry - h)}${arc(rx, -ry)}z`
}

/** How far a blur of so many pixels can be seen, for the part that a filter works on. */
const SOFT = 3
const family = (font: string) => `'${font}', '${font} Variable', system-ui, sans-serif`

/** The part of a design in `area`, as the text of a file. `photos` has the pictures by their names, and `tile` is grain.png as a `data:` address. */
export function svg(tree: Tree, area: Box, placed: Record<string, Placed>, photos: Record<string, Photo>, tile = ''): string {
  const { tokens, styles } = tree, taken = new Set(tree.branches.keys()), shared = new Map<string, string>(), defs: Element[] = []
  /** Puts something in the file that others refer to, once. */
  const define = (name: string, element: Element): string => {
    const text = write(element), known = shared.get(text)
    if (known) return known
    const id = freeId(taken, name)
    taken.add(id)
    shared.set(text, id)
    defs.push({ ...element, attributes: { id, ...element.attributes } })
    return id
  }
  const refer = (name: string, element: Element) => `url(#${define(name, element)})`
  /** The color or gradient, as the attributes for a fill or a stroke. `back` undoes a turn of what is painted, which the gradient does not take part in. Many programs know no color with an opacity in it. */
  const paint = (prop: 'fill' | 'stroke' | 'stop', fill: Fill, box: Box, back: string[] = []): Attributes => {
    const name = prop === 'stop' ? 'stop-color' : prop
    if (typeof fill !== 'object') {
      const color = String(resolve(tokens, fill)), opacity = color.length > 7 ? parseInt(color.slice(7), 16) / 255 : 1
      return { [name]: color.slice(0, 7), ...(opacity < 1 && { [`${prop}-opacity`]: opacity }) }
    }
    const stops = even(tokens, fill.stops).map(({ at, color }) => make('stop', { offset: at, ...paint('stop', color, box) })), units = { gradientUnits: 'userSpaceOnUse' }
    if (fill.type === 'radial') {
      const place = `translate(${rounded(box.x + fill.x * box.w)} ${rounded(box.y + fill.y * box.h)}) ${scaled(fill.radius * box.w, fill.radius * box.h)}`
      return { [name]: refer('paint', make('radialGradient', { ...units, cx: 0, cy: 0, r: 1, gradientTransform: listed([...back, place]) }, stops)) }
    }
    const [[x1, y1], [x2, y2]] = axis(fill, box.w, box.h)
    return { [name]: refer('paint', make('linearGradient', { ...units, x1: box.x + x1, y1: box.y + y1, x2: box.x + x2, y2: box.y + y2, gradientTransform: listed(back) }, stops)) }
  }
  const soft = (blur: number, { x, y, w, h }: Box) => {
    const by = SOFT * blur
    return refer('blur', make('filter', { filterUnits: 'userSpaceOnUse', x: x - by, y: y - by, width: w + 2 * by, height: h + 2 * by, 'color-interpolation-filters': 'sRGB' }, [make('feGaussianBlur', { stdDeviation: blur })]))
  }
  /** All that is painted of a layer, in its own place. */
  const reach = ({ node, children }: Branch): Box => {
    const { w, h, ink } = placed[node.id]!, more = Math.max(...beyond(tree, node.id, { angle: 0, ink })) + SOFT * node.blur
    const inside = children.filter(({ node }) => placed[node.id]).map((child) => {
      const { x, y, w, h } = placed[child.node.id]!, all = reach(child)
      return { ...all, x: x + all.x, y: y + all.y, rotation: child.node.rotation, middle: { x: x + w / 2, y: y + h / 2 } }
    })
    const { x, y, w: wide, h: high } = bounds([{ x: 0, y: 0, w, h, rotation: 0, middle: { x: 0, y: 0 } }, ...inside])!
    return { x: x - more, y: y - more, w: wide + 2 * more, h: high + 2 * more }
  }

  /** A box or ellipse that is `by` smaller on each side. */
  const shape = (round: boolean, w: number, h: number, radius: number, by = 0, at = { x: 0, y: 0 }) => {
    if (round) return make('ellipse', { cx: at.x + w / 2, cy: at.y + h / 2, rx: w / 2 - by, ry: h / 2 - by })
    const x = at.x + by, y = at.y + by, corner = Math.max(0, Math.min(radius, w / 2, h / 2) - by)
    return make('rect', { x: x || undefined, y: y || undefined, width: w - 2 * by, height: h - 2 * by, rx: corner || undefined })
  }
  const painted = (element: Element, attributes: Attributes) => ({ ...element, attributes: { ...element.attributes, ...attributes } })

  /** The same as src-tauri/src/pictures.rs does to the photo on the canvas. The file has the whole photo, so another program can take it back. */
  const adjust = ({ brightness, contrast, grayscale }: Picture): string | undefined => {
    const linear = (slope: number, intercept?: number) => make('feComponentTransfer', {}, ['R', 'G', 'B'].map((part) => make(`feFunc${part}`, { type: 'linear', slope, intercept })))
    const steps = [
      ...(brightness !== 1 ? [linear(brightness)] : []), ...(contrast !== 1 ? [linear(contrast, 0.5 - contrast / 2)] : []),
      ...(grayscale ? [make('feColorMatrix', { type: 'saturate', values: 1 - grayscale })] : []),
    ]
    return steps.length ? refer('photo', make('filter', { x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' }, steps)) : undefined
  }
  /** Film grain as a small picture that repeats. */
  const grainy = (size: number): Attributes => {
    const side = TILE * size
    return { fill: refer('grain', make('pattern', { patternUnits: 'userSpaceOnUse', width: side, height: side }, [make('image', { width: side, height: side, href: tile, preserveAspectRatio: 'none' })])) }
  }

  /** The part of a photo that a frame shows, as CSS has it: see `Photo` in NodeView.tsx. */
  const photo = (picture: Picture, w: number, h: number, radius: number): Element[] => {
    const { file } = picture, found = photos[file], frame = shape(false, w, h, radius)
    if (!found) return [painted(frame, { fill: '#D4D4D4' })]
    const { x: left, y: top, w: wide, h: high } = sheet(picture, found, { w, h })
    const place = { x: left, y: top, width: wide, height: high }, source = { href: found.data, preserveAspectRatio: 'none' }, filter = adjust(picture)
    const image = many.has(file)
      ? make('use', { href: `#${define('photo', make('image', { width: found.w, height: found.h, ...source }))}`, transform: listed([...translate(left, top), scaled(wide / found.w)]), filter })
      : make('image', { ...place, ...source, filter })
    const fits = !radius && Math.abs(place.width - w) < 0.01 && Math.abs(place.height - h) < 0.01
    return fits ? [image] : [make('g', { 'clip-path': refer('clip', make('clipPath', {}, [frame])) }, [image])]
  }
  const files = [...tree.branches.values()].flatMap(({ node }) => (node.type === 'frame' && node.picture ? Array<string>(node.picture.front ? 2 : 1).fill(node.picture.file) : []))
  const many = new Set(files.filter((file, i) => files.indexOf(file) !== i))

  /** What a frame or shape is itself: its shadows, and on top of them its fill, photo and stroke. */
  const body = (node: Of<'frame'> | Of<'shape'>, w: number, h: number): { under: Element[]; own: Element[]; front: Element[] } => {
    const box = { x: 0, y: 0, w, h }, round = node.type === 'shape' && node.kind === 'ellipse', radius = Math.min(resolve(tokens, node.radius) as number, w / 2, h / 2)
    const picture = node.type === 'frame' ? node.picture : undefined, solid = (picture && photos[picture.file]) || (typeof node.fill === 'string' && String(resolve(tokens, node.fill)).length === 7)
    const shadows = node.shadows.toReversed().flatMap(({ x, y, blur, spread, color }) => {
      const wide = w + 2 * spread, high = h + 2 * spread
      if (wide <= 0 || high <= 0) return []
      const place = { x: x - spread, y: y - spread }, all = { ...place, w: wide, h: high }
      return [painted(shape(round, wide, high, radius && Math.max(0, radius + spread), 0, place), { ...paint('fill', color, all), ...(blur && { filter: soft(blur / 2, all) }) })]
    })
    // As in CSS, a shadow is not seen through its layer.
    const far = 2 * Math.max(...beyond(tree, node.id, { angle: 0 }))
    const around = () => refer('clip', make('clipPath', {}, [make('path', { 'clip-rule': 'evenodd', d: outline(-far, -far, w + 2 * far, h + 2 * far, 0, 0) + outline(0, 0, w, h, round ? w / 2 : radius, round ? h / 2 : radius) })]))
    const under = !shadows.length || solid ? shadows : [make('g', { 'clip-path': around() }, shadows)]
    const fill = node.fill === undefined ? [] : [painted(shape(round, w, h, radius), paint('fill', node.fill, box))]
    const thick = resolve(tokens, node.strokeWidth) as number
    const stroke = () => {
      if (node.stroke === undefined || !thick) return []
      if (2 * thick >= Math.min(w, h)) return [painted(shape(round, w, h, radius), paint('fill', node.stroke, box))]
      const inner = Math.max(0, radius - thick)
      // The outer corner of a stroke would get another radius.
      if (!round && radius && radius < thick / 2) return [make('path', { d: outline(0, 0, w, h, radius, radius) + outline(thick, thick, w - 2 * thick, h - 2 * thick, inner, inner), ...paint('fill', node.stroke, box), 'fill-rule': 'evenodd' })]
      return [painted(shape(round, w, h, radius, thick / 2), { fill: 'none', ...paint('stroke', node.stroke, box), 'stroke-width': thick })]
    }
    const own = [...(picture ? photo(picture, w, h, radius) : []), ...stroke(), ...(node.grain ? [painted(shape(round, w, h, radius), { ...grainy(node.grainSize), opacity: node.grain })] : [])], found = picture?.front && photos[picture.file]
    if (!found) return { under, own: [...fill, ...own], front: [] }
    const place = laid(picture.front!, sheet(picture, found, { w, h })), path = (transform: string) => make('path', { d: picture.front!.path, transform })
    const clip = (one: Element) => ({ 'clip-path': refer('front', make('clipPath', {}, [one])) }), front = [make('g', clip(path(place)), own)]
    if (!found.clear?.has(node.id)) return { under, own: [...fill, ...own], front }
    // As `hole` in picture.ts has it.
    const [first, ...rest] = SHIFTS.map((by) => path(`translate(${by.join(' ')}) ${place}`))
    const mask = make('mask', { maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: w, height: h }, [make('rect', { width: w, height: h, fill: '#FFFFFF' }), rest.reduce((inside, one) => make('g', clip(one), [inside]), first!)])
    return { under, own: [...fill, make('g', { mask: refer('under', mask) }, own)], front }
  }

  const written = (node: Of<'text'>, { w, h, runs = [], letters: at }: Placed): Element[] => {
    const { font = 'Inter', size, weight, letterSpacing = 0, italic } = letters(styles, node), high = resolve(tokens, size) as number, box = at ?? { x: 0, y: 0, w, h }
    const turned = node.direction === 'turned', back = turned ? [`translate(0 ${rounded(w)})`, 'rotate(-90)'] : []
    const words = runs.map(({ x, y, words, look }) => write(make('tspan', {
      x, y, 'font-family': look?.font && family(look.font), 'font-weight': look?.weight, 'font-style': look?.italic === undefined ? undefined : look.italic ? 'italic' : 'normal', ...(look?.color && paint('fill', look.color, box, back)),
    }, escaped(words))))
    if (!words.length) return []
    return [make('text', {
      // Only where they are needed: they would take the place of those that all layers get.
      ...(turned && { transform: listed([...translate(w, 0), 'rotate(90)']) }), ...(node.direction === 'upright' && isEastAsian(node.text) && { style: "font-feature-settings: 'vert'" }),
      'font-family': family(font), 'font-size': high, 'font-weight': weight, 'font-style': italic ? 'italic' : undefined, 'letter-spacing': (node.direction !== 'upright' && letterSpacing * high) || undefined, ...paint('fill', node.color, box, back), 'xml:space': 'preserve',
    }, words.join(''))]
  }

  const icon = (node: Of<'vector'>, { w, h }: Placed): Element[] => {
    const [left, top, wide, high] = node.viewBox, scale = Math.min(w / wide, h / high), box = { x: left, y: top, w: wide, h: high }
    if (node.fill === undefined && node.stroke === undefined) return []
    const steps = [...translate((w - wide * scale) / 2, (h - high * scale) / 2), ...(Math.abs(scale - 1) > 1e-4 ? [scaled(scale)] : []), ...translate(-left, -top)]
    return [make('path', {
      transform: listed(steps), d: node.path, ...(node.fill === undefined ? { fill: 'none' } : paint('fill', node.fill, box)), 'fill-rule': node.fillRule === 'evenodd' ? 'evenodd' : undefined,
      ...(node.stroke !== undefined && { ...paint('stroke', node.stroke, box), 'stroke-width': resolve(tokens, node.strokeWidth), ...(node.strokeCap === 'round' && { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }) }),
    })]
  }

  const blends = ({ node, children }: Branch): boolean => children.some((child) => child.node.blend !== 'normal' || blends(child))
  const layer = (branch: Branch, top = false): Element[] => {
    const { node, children } = branch, place = placed[node.id]
    // Like the picture, unless it is what was asked for.
    if (!place || (!node.opacity && !(top && tree.roots.length === 1))) return []
    const { x, y, w, h } = place, inside = () => children.flatMap((child) => layer(child))
    let parts: Element[]
    if (node.type === 'text') parts = written(node, place)
    else if (node.type === 'vector') parts = icon(node, place)
    else if (node.type === 'shape') { const { under, own } = body(node, w, h); parts = [...under, ...own] }
    else if (node.type === 'group') parts = inside()
    else if (node.type === 'line') {
      const thick = resolve(tokens, node.strokeWidth) as number, [start, end] = [node.start === 'arrow', node.end === 'arrow'], corners = points(w, thick, start, end), ys = corners.map(({ y }) => y), high = Math.max(...ys) - Math.min(...ys)
      parts = start || end ? [make('polygon', { points: corners.map(({ x, y }) => `${rounded(x)},${rounded(y)}`).join(' '), ...paint('fill', node.stroke, { x: 0, y: (thick - high) / 2, w, h: high }) })]
        : [make('line', { x1: 0, y1: thick / 2, x2: w, y2: thick / 2, ...paint('stroke', node.stroke, { x: 0, y: 0, w, h: thick }), 'stroke-width': thick })]
    } else {
      const all = inside(), { under, own, front } = body(node, w, h)
      const cut = (some: Element[]) => (some.length ? together({ 'clip-path': refer('clip', make('clipPath', {}, [shape(false, w, h, resolve(tokens, node.radius) as number)])) }, some) : [])
      // In SVG, what is cut off as one mixes only with what is cut off too. So the fill is, if something blends with it.
      if (node.clip !== true) parts = [...under, ...own, ...all, ...front]
      else if (blends(branch)) parts = [...under, ...cut([...own, ...all, ...front])]
      else parts = [...under, ...own, ...cut(all), ...front]
      if (typeof node.clip === 'object') {
        const { path, viewBox: [left, top, wide, high] } = node.clip
        parts = together({ 'clip-path': refer('clip', make('clipPath', {}, [make('path', { d: path, transform: listed([scaled(w / wide, h / high), ...translate(-left, -top)]) })])) }, parts)
      }
    }
    // What blends in it stops at its edge in CSS, and SVG has to be told.
    const style = [...(node.blend === 'normal' ? [] : [`mix-blend-mode:${node.blend}`]), ...((top || node.rotation) && blends(branch) ? ['isolation:isolate'] : [])]
    return parts.length ? together({
      id: node.id, transform: listed([...translate(x, y), ...(node.rotation ? [`rotate(${[node.rotation, w / 2, h / 2].map(rounded).join(' ')})`] : [])]), opacity: node.opacity === 1 ? undefined : node.opacity,
      filter: node.blur ? soft(node.blur, reach(branch)) : undefined, style: style.join(';') || undefined,
    }, parts) : []
  }

  const layers = tree.roots.flatMap((root) => layer(root, true)), { x, y, w, h } = area
  const file = write(make('svg', { xmlns: 'http://www.w3.org/2000/svg', width: w, height: h, viewBox: [x, y, w, h].map(rounded).join(' ') }, [...(defs.length ? [make('defs', {}, defs)] : []), ...layers]))
  return `${file.replace(/\/>$/, () => (defs.length + layers.length ? '/>' : '>\n</svg>'))}\n`
}
