import { pieces, type Look } from './accents.ts'
import type { Accent } from './generated/Accent.ts'

// WebKitGTK puts the upright letters of vertical-rl on top of each other, so each letter gets a cell of its own.

/** A letter, or the space between words. */
export type Cell = { words: string; look?: Look; space: boolean }

/** Made for the first text that needs them. */
let letters: Intl.Segmenter | undefined, words: Intl.Segmenter | undefined

/** Spaces between words, and what cannot be seen but lets a line end. Not those that hold words together. */
const GAP = /((?:(?![\u00a0\u2007\u202f\ufeff])\s|[\u200b\u00ad])+)/
const HOLDS = /^[\u00a0\u2007\u202f\ufeff\u2060]$/
const EAST_ASIAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\u30fc\uff00-\uff60]/u
/** A line can end next to these. */
const FREE = new RegExp(`${EAST_ASIAN.source}|\\p{Script=Hangul}`, 'u')
/** Written without spaces between words. */
const UNSPACED = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const OPENS = /^[(\[{（［｛〔〈《「『【“‘]$/, CLOSES = /^[)\]}）］｝〕〉》」』】”’、。，．・：；？！,.:;?!%…]$/
const DASH = /^[-‐–—]$/

/** Whether a text has letters with another shape in lines that run down. */
export const isEastAsian = (text: string): boolean => EAST_ASIAN.test(text)

/** Whether a line can end between two letters of a word. `inside` is false when the first of them starts the word. */
function breaks(one: string, next: string, inside: boolean): boolean {
  if (HOLDS.test(one) || HOLDS.test(next) || OPENS.test(one) || CLOSES.test(next)) return false
  return FREE.test(one) || FREE.test(next) || (inside && DASH.test(one) && /\p{L}/u.test(next))
}

/** Where the words of a text start that has no spaces between them. */
function starts(text: string): Set<number> {
  if (!UNSPACED.test(text)) return new Set()
  return new Set(Array.from((words ??= new Intl.Segmenter(undefined, { granularity: 'word' })).segment(text), ({ index }) => index))
}

/** The cells of a text that runs down with upright letters. Those that stay on one line are together. */
export function stacked(text: string, accents: readonly Accent[]): Cell[][] {
  const groups: Cell[][] = [], among = starts(text)
  let word: Cell[] | null = null, at = 0
  for (const { words, look } of pieces(text, accents)) for (const part of words.split(GAP)) {
    if (!part) continue
    if (GAP.test(part)) { groups.push([{ words: part, ...(look && { look }), space: true }]); word = null; at += part.length; continue }
    for (const { segment } of (letters ??= new Intl.Segmenter()).segment(part)) {
      const last: string | undefined = word?.at(-1)!.words, cell = { words: segment, ...(look && { look }), space: HOLDS.test(segment) }
      if (word && !breaks(last!, segment, word.length > 1) && !(UNSPACED.test(segment) && UNSPACED.test(last!) && among.has(at))) word.push(cell)
      else groups.push(word = [cell])
      at += segment.length
    }
  }
  return groups
}
