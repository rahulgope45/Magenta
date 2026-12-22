import type { Doc } from './generated/Doc.ts'

export type Tokens = Doc['tokens']

/** The value itself, or what the token it names holds. Rust has already checked that the token exists. */
export const resolve = (tokens: Tokens, value: string | number | undefined) =>
  typeof value === 'string' && value.startsWith('$') ? tokens[value.slice(1)] : value
