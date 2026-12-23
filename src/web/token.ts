import type { Doc } from './generated/Doc.ts'
import type { TextNode } from './generated/TextNode.ts'
import type { TextStyle } from './generated/TextStyle.ts'

export type Tokens = Doc['tokens']
export type Styles = Doc['textStyles']

/** The value itself, or what the token it names holds. Rust has already checked that the token exists. */
export const resolve = (tokens: Tokens, value: string | number | undefined) =>
  typeof value === 'string' && value.startsWith('$') ? tokens[value.slice(1)] : value

/** How the letters of a text look: as its style says, or its own. A preview can have both, and then the style is newer. */
export const letters = (styles: Styles, node: TextNode): Partial<TextStyle> => (node.style === undefined ? undefined : styles[node.style]) ?? node
