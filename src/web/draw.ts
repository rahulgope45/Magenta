import { between, type Box, type Point } from './drag.ts'
import type { Check } from './generated/Check.ts'
import type { Node } from './node.ts'

/** What is drawn with a drag. */
export type Drawable = 'frame' | 'rectangle' | 'ellipse' | 'line' | 'arrow'
/** What is drawn by hand. */
export type Pen = 'pencil' | 'brush'
/** What a press on the canvas does. */
export type Tool = 'select' | 'scale' | Drawable | Pen | 'text' | Around
/** Draws around the part of the selected photo that comes in front of what is in its frame. */
type Around = 'around'
/** The frame a new layer goes into, or null for the canvas. In a row or column it also has a place in the order. */
export type Place = { parent: string | null; index?: number }
/** A layer that is not in the design yet. */
export type New = { node: Node; place: Place }

/** The key of each tool. The image is no tool, because choosing one asks for a file at once. */
export const KEYS = { v: 'select', k: 'scale', f: 'frame', r: 'rectangle', o: 'ellipse', l: 'line', a: 'arrow', p: 'pencil', b: 'brush', t: 'text', i: 'image' } as const satisfies Record<string, Tool | 'image'>

/** Frames of a usual size. */
export const READY = [
  { name: 'Phone', w: 390, h: 844 },
  { name: 'Tablet', w: 820, h: 1180 },
  { name: 'Laptop', w: 1440, h: 900 },
  { name: 'Desktop', w: 1920, h: 1080 },
  { name: 'Square post', w: 1080, h: 1080 },
] as const

/** How large something is that was made with a click. */
const USUAL = 100
/** Thick enough to see at a glance. */
const THICK = 2
/** The room between two frames. */
const APART = 80
/** The longest name that is made from a text. */
const LONGEST = 30

type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat'>
export function toolFor({ key, ctrlKey, metaKey, altKey, repeat }: Key): Tool | 'image' | null {
  const name = key.toLowerCase()
  return ctrlKey || metaKey || altKey || repeat || !Object.hasOwn(KEYS, name) ? null : KEYS[name as keyof typeof KEYS]
}

/** Whether a press selects and drags layers, and draws nothing. */
export const picks = (tool: Tool): tool is 'select' | 'scale' => tool === 'select' || tool === 'scale'
/** Whether it draws by hand. These stay on for the next line. */
export const isPen = (tool: Tool): tool is Pen => tool === 'pencil' || tool === 'brush'

/** The tools in the bar. The one that draws around a part of a photo is in the side panel. */
export type Shown = Exclude<Tool, Around> | 'image'
/** Whether a drag is followed point by point. */
export const byHand = (tool: Tool): tool is Pen | Around => isPen(tool) || tool === 'around'

const whole = ({ x, y }: Point): Point => ({ x: Math.round(x) + 0, y: Math.round(y) + 0 })

/** The box between the start and the end of a drag. `even` makes it a square, from the corner where the drag began. */
export function rect(start: Point, end: Point, even = false): Box {
  const from = whole(start), to = whole(end), across = to.x - from.x, down = to.y - from.y, longer = Math.max(Math.abs(across), Math.abs(down))
  const w = Math.max(1, even ? longer : Math.abs(across)), h = Math.max(1, even ? longer : Math.abs(down))
  return { x: across < 0 ? from.x - w : from.x, y: down < 0 ? from.y - h : from.y, w, h }
}

/** The id of a layer that is still being drawn. With a space, so that no layer in a design can have it. */
export const UNSAVED = 'not saved'

export function freeId(taken: { has: (id: string) => boolean }, name: string): string {
  let id = name
  for (let n = 2; taken.has(id); n++) id = `${name}-${n}`
  return id
}

/** The id and name of something that is called after another one: after "Phone 2" comes "Phone 3". `plain` is for a name that an id cannot have. */
export function next(taken: { has: (id: string) => boolean }, name: string, plain = 'frame'): { id: string; name: string } {
  const base = name.replace(/ \d+$/, ''), id = freeId(taken, base.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50).replace(/^-|-$/g, '') || plain)
  const number = id.match(/-(\d+)$/)?.[1]
  return { id, name: number ? `${base} ${number}` : base }
}

/** The name for the layer list: "square-post-2" is Square post 2. */
export const called = (id: string) => id.slice(0, 1).toUpperCase() + id.slice(1).replaceAll('-', ' ')

/** The name of a text: how it begins. */
export function words(text: string): string {
  // Whole letters, because half an emoji cannot be saved.
  const line = [...text.trim().split('\n')[0]!.trim()]
  if (line.length <= LONGEST) return line.join('') || 'Text'
  const cut = line.slice(0, LONGEST + 1).lastIndexOf(' ')
  return `${line.slice(0, cut > 0 ? cut : LONGEST).join('')}…`
}

/** What every layer has. */
export const EVERY = { opacity: 1, blur: 0, blend: 'normal', rotation: 0, free: false, intended: [] as Check[] } as const

export const frame = (id: string, name: string, box: Box): Node => ({
  ...EVERY, id, name, type: 'frame', ...box, fill: '#FFFFFF', strokeWidth: 1, radius: 0, layout: 'none', gap: 0, padding: 0,
  align: 'start', justify: 'start', clip: false, glass: 0, grain: 0, grainSize: 1, shadows: [], children: [],
})

/** A text without words, with its first line around the point. */
export function text(id: string, { x, y }: Point): Node {
  const size = 16, lineHeight = 1.4
  return {
    ...EVERY, id, name: 'Text', type: 'text', ...whole({ x, y: y - size * lineHeight / 2 }), w: 'hug', h: 'hug', text: '', color: '#1A1A1A',
    font: 'Inter', size, weight: 400, lineHeight, letterSpacing: 0, italic: false, textAlign: 'left', direction: 'across', accents: [],
  }
}

/** What a drag from one point to another makes, or a click when there is no other. `even` is for Shift, and `flows` for a place in a row or column. */
export function draw(tool: Drawable, id: string, from: Point, to: Point | null, even: boolean, flows = false): Node {
  const name = called(id)
  if (tool === 'line' || tool === 'arrow') {
    const start = whole(from), end = to ? whole(to) : { x: start.x + USUAL, y: start.y }
    // Turning takes no room in a row or column, so there a line would lie over its neighbors. It can only point back.
    const long = Math.hypot(end.x - start.x, end.y - start.y) * (end.x < start.x ? -1 : 1)
    const line = between(start, flows ? { x: start.x + long, y: start.y } : end, THICK, 1, even)
    return { ...EVERY, id, name, type: 'line', ...line, stroke: '#1A1A1A', strokeWidth: THICK, start: 'none', end: tool === 'arrow' ? 'arrow' : 'none' }
  }
  const box = rect(from, to ?? { x: from.x + USUAL, y: from.y + USUAL }, even)
  if (tool === 'frame') return frame(id, name, box)
  // Can be seen on white and on the canvas.
  return { ...EVERY, id, name, type: 'shape', ...box, kind: tool, fill: '#C9C9C4', strokeWidth: 1, radius: 0, grain: 0, grainSize: 1, shadows: [] }
}

/** Where a new frame goes on the canvas: to the right of all others, level with the last one. */
export function beside(frames: Box[]): Point {
  const last = frames.toSorted((a, b) => a.x + a.w - b.x - b.w).at(-1)
  return last ? whole({ x: last.x + last.w + APART, y: last.y }) : { x: 0, y: 0 }
}
