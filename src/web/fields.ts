import type { FrameNode } from './generated/FrameNode.ts'
import type { GroupNode } from './generated/GroupNode.ts'
import type { LineNode } from './generated/LineNode.ts'
import type { Layout } from './generated/Layout.ts'
import type { Node } from './generated/Node.ts'
import type { Picture } from './generated/Picture.ts'
import type { Shadow } from './generated/Shadow.ts'
import type { ShapeNode } from './generated/ShapeNode.ts'
import type { TextNode } from './generated/TextNode.ts'
import type { TextStyle } from './generated/TextStyle.ts'
import type { VectorNode } from './generated/VectorNode.ts'
import { SIDES, sidesOf, type Tokens } from './token.ts'

/**
 * How a property is edited. `text` and `lines` may be empty, and a `word` or `font` then goes back to the default.
 * A `measure` is a number or a token. A `size` is that, hug or fill, a `side` that or fill, and a `content` that or hug.
 * `padding` is one, two or four measures. A `fill` is a color or a gradient. A `style` is the name of a text style, and a `yes` is true or false.
 */
export type Field =
  | { kind: 'text' | 'lines' | 'word' | 'number' | 'size' | 'side' | 'content' | 'measure' | 'padding' | 'color' | 'fill' | 'shadows' | 'style' | 'clip' | 'picture' | 'yes' | 'font' | 'accents' | 'shown' | 'free'; label: string }
  | { kind: 'choice'; label: string; options: readonly string[] }

/** One for every property, so that a new one in Rust does not compile until it has a field. The findings that are `intended` are only shown to agents. */
type Table<T> = Record<Exclude<keyof T, 'id' | 'type' | 'children' | 'intended'>, Field>

const ALL = {
  name: { kind: 'text', label: 'Name' },
  x: { kind: 'measure', label: 'X' },
  y: { kind: 'measure', label: 'Y' },
  free: { kind: 'free', label: 'Place' },
  w: { kind: 'size', label: 'Width' },
  h: { kind: 'size', label: 'Height' },
  opacity: { kind: 'number', label: 'Opacity' },
  blur: { kind: 'number', label: 'Blur' },
  blend: { kind: 'choice', label: 'Blend', options: ['normal', 'multiply', 'screen', 'overlay', 'plus-lighter'] },
  rotation: { kind: 'number', label: 'Rotation' },
} as const satisfies Record<string, Field>
const PAINT = {
  fill: { kind: 'fill', label: 'Fill' },
  stroke: { kind: 'fill', label: 'Stroke' },
  strokeWidth: { kind: 'measure', label: 'Stroke width' },
} as const satisfies Record<string, Field>
const GRAIN = {
  grain: { kind: 'number', label: 'Grain' },
  grainSize: { kind: 'number', label: 'Grain size' },
} as const satisfies Record<string, Field>

const FRAME: Table<FrameNode> = {
  ...ALL,
  fill: PAINT.fill,
  picture: { kind: 'picture', label: 'Picture' },
  stroke: PAINT.stroke,
  strokeWidth: PAINT.strokeWidth,
  radius: { kind: 'measure', label: 'Radius' },
  layout: { kind: 'choice', label: 'Layout', options: ['none', 'row', 'column'] },
  gap: { kind: 'measure', label: 'Gap' },
  padding: { kind: 'padding', label: 'Padding' },
  align: { kind: 'choice', label: 'Align', options: ['start', 'center', 'end', 'stretch'] },
  justify: { kind: 'choice', label: 'Justify', options: ['start', 'center', 'end', 'between'] },
  clip: { kind: 'clip', label: 'Clip' },
  glass: { kind: 'number', label: 'Glass' },
  ...GRAIN,
  shadows: { kind: 'shadows', label: 'Shadows' },
}
/** The fonts that come with the app: see fonts.css. Others have to be installed. */
export const FONTS = ['Inter', 'Fraunces', 'Instrument Serif', 'Bricolage Grotesque', 'Space Grotesk', 'JetBrains Mono'] as const
/** What a text style holds. A text has them too, unless it has a style. */
export const LETTERS: Record<keyof TextStyle, Field> = {
  font: { kind: 'font', label: 'Font' },
  size: { kind: 'measure', label: 'Font size' },
  weight: { kind: 'number', label: 'Weight' },
  lineHeight: { kind: 'number', label: 'Line height' },
  letterSpacing: { kind: 'number', label: 'Spacing' },
  italic: { kind: 'yes', label: 'Italic' },
}
const TEXT: Table<TextNode> = {
  ...ALL,
  text: { kind: 'lines', label: 'Text' },
  color: { kind: 'fill', label: 'Color' },
  style: { kind: 'style', label: 'Style' },
  ...LETTERS,
  textAlign: { kind: 'choice', label: 'Align', options: ['left', 'center', 'right'] },
  direction: { kind: 'choice', label: 'Direction', options: ['across', 'upright', 'turned'] },
  accents: { kind: 'accents', label: 'Accents' },
}
const VECTOR: Table<VectorNode> = {
  ...ALL,
  ...PAINT,
  strokeCap: { kind: 'choice', label: 'Stroke ends', options: ['butt', 'round'] },
  fillRule: { kind: 'choice', label: 'Fill rule', options: ['nonzero', 'evenodd'] },
  viewBox: { kind: 'shown', label: 'View box' },
  path: { kind: 'shown', label: 'Path' },
}
const SHAPE: Table<ShapeNode> = {
  ...ALL,
  w: { kind: 'side', label: 'Width' },
  h: { kind: 'side', label: 'Height' },
  kind: { kind: 'choice', label: 'Kind', options: ['rectangle', 'ellipse'] },
  ...PAINT,
  radius: { kind: 'measure', label: 'Radius' },
  ...GRAIN,
  shadows: { kind: 'shadows', label: 'Shadows' },
}
const { h: _, ...FLAT } = ALL
const ENDS = ['none', 'arrow'] as const
const LINE: Table<LineNode> = {
  ...FLAT,
  w: { kind: 'side', label: 'Length' },
  stroke: { kind: 'fill', label: 'Color' },
  strokeWidth: { kind: 'measure', label: 'Thickness' },
  start: { kind: 'choice', label: 'Start', options: ENDS },
  end: { kind: 'choice', label: 'End', options: ENDS },
}
const GROUP: Table<GroupNode> = { ...ALL, x: { kind: 'number', label: 'X' }, y: { kind: 'number', label: 'Y' }, w: { kind: 'number', label: 'Width' }, h: { kind: 'number', label: 'Height' } }
const TABLES: Record<Node['type'], Record<string, Field>> = { frame: FRAME, text: TEXT, vector: VECTOR, shape: SHAPE, line: LINE, group: GROUP }
export const SHADOW: Record<keyof Shadow, Field> = {
  x: { kind: 'number', label: 'X' },
  y: { kind: 'number', label: 'Y' },
  blur: { kind: 'number', label: 'Blur' },
  spread: { kind: 'number', label: 'Spread' },
  color: { kind: 'color', label: 'Color' },
}

/** What can be changed about a photo besides the part that shows. */
export const ADJUST: Record<Exclude<keyof Picture, 'file' | 'x' | 'y' | 'zoom' | 'front'>, Field & { usual: number }> = {
  brightness: { kind: 'number', label: 'Brightness', usual: 1 },
  contrast: { kind: 'number', label: 'Contrast', usual: 1 },
  grayscale: { kind: 'number', label: 'Grayscale', usual: 0 },
}

/** The kinds of size in a group, which nothing can fill: it is as large as what is in it. */
const HELD: { [kind in Field['kind']]?: 'content' | 'number' } = { size: 'content', side: 'number' }

/** The fields of a node in the order they are shown, without those that do nothing. `parent` is the layout of its frame, or a group. */
export function fields(node: Node, parent: Layout | 'group'): [string, Field][] {
  const inLine = parent === 'row' || parent === 'column', idle = !inLine ? ['free'] : node.free ? [] : ['x', 'y']
  if (node.type === 'frame' && node.layout === 'none') idle.push('gap', 'padding', 'align', 'justify')
  if (node.type === 'frame' && !node.picture) idle.push('picture')
  if (node.type === 'shape' && node.kind === 'ellipse') idle.push('radius')
  if ('grain' in node && !node.grain) idle.push('grainSize')
  if (node.type === 'vector' && node.stroke === undefined) idle.push('strokeCap')
  if (node.type === 'text' && node.style !== undefined) idle.push(...Object.keys(LETTERS))
  const shown = Object.entries<Field>(TABLES[node.type]).filter(([key]) => !idle.includes(key))
  return parent === 'group' ? shown.map(([key, field]) => [key, { ...field, kind: HELD[field.kind] ?? field.kind } as Field]) : shown
}

/** What was typed, as the format spells it. What makes no sense is passed on, so that Rust can say why. */
export function typed({ kind }: Field, draft: string): unknown {
  if (kind === 'text' || kind === 'lines') return draft
  const word = draft.trim()
  if (!word) return null
  if (kind === 'padding') {
    const all = word.split(/[\s,]+/).filter(Boolean).map((one) => typed({ kind: 'measure', label: '' }, one))
    return all.length === 1 ? all[0] : all.length === 2 ? all : all.length === 4 ? Object.fromEntries(SIDES.map((side, i) => [side, all[i]])) : word
  }
  const number = Number(word)
  return (kind === 'number' || kind === 'size' || kind === 'side' || kind === 'content' || kind === 'measure') && Number.isFinite(number) ? number : word
}

/** Padding as it is typed: one value, vertical and horizontal, or top, right, bottom and left. */
export function inShort(padding: FrameNode['padding']): string {
  const { top, right, bottom, left } = sidesOf(padding)
  return (top !== bottom || left !== right ? [top, right, bottom, left] : top !== left ? [top, left] : [top]).join(' ')
}

const NUMBERS: readonly Field['kind'][] = ['measure', 'size', 'side', 'content']
/** Tokens that fit the field, as `$name` and value. */
export function fitting({ kind }: Field, tokens: Tokens): [string, string | number][] {
  const fits = kind === 'color' || kind === 'fill' ? 'string' : NUMBERS.includes(kind) ? 'number' : null
  return Object.entries(tokens).filter(([, value]) => typeof value === fits).map(([name, value]) => [`$${name}`, value])
}
