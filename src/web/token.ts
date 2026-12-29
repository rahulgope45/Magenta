import type { Doc } from './generated/Doc.ts'
import type { FrameNode } from './generated/FrameNode.ts'
import type { TextNode } from './generated/TextNode.ts'
import type { TextStyle } from './generated/TextStyle.ts'

export type Tokens = Doc['tokens']
export type Styles = Doc['textStyles']

/** The value itself, or what the token it names holds. Rust has already checked that the token exists. */
export const resolve = (tokens: Tokens, value: string | number | undefined) =>
  typeof value === 'string' && value.startsWith('$') ? tokens[value.slice(1)] : value

/** How the letters of a text look: as its style says, or its own. A preview can have both, and then the style is newer. */
export const letters = (styles: Styles, node: TextNode): Partial<TextStyle> => (node.style === undefined ? undefined : styles[node.style]) ?? node

type Padding = FrameNode['padding']
export const SIDES = ['top', 'right', 'bottom', 'left'] as const

/** The padding of each side, however it is written. */
export function sidesOf(padding: Padding): Record<(typeof SIDES)[number], number | string> {
  if (typeof padding !== 'object') return { top: padding, right: padding, bottom: padding, left: padding }
  if (!Array.isArray(padding)) return { top: 0, right: 0, bottom: 0, left: 0, ...padding }
  const [vertical, horizontal] = padding
  return { top: vertical, right: horizontal, bottom: vertical, left: horizontal }
}

/** Padding as CSS has it. */
export const padded = (tokens: Tokens, padding: Padding) => { const all = sidesOf(padding); return SIDES.map((side) => `${resolve(tokens, all[side])}px`).join(' ') }
