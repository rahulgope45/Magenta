import { pieces, type Look } from './accents.ts'
import type { Accent } from './generated/Accent.ts'

// WebKitGTK puts the upright letters of vertical-rl on top of each other, so each letter gets a cell of its own.

/** A letter, or the space between words. */
export type Cell = { words: string; look?: Look; space: boolean }

/** Made for the first such text. */
let letters: Intl.Segmenter | undefined
/** Between these, a line may end anywhere. */
const FREE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\u30fc\uff00-\uff60]/u

/** Whether a text has letters with another shape in lines that run down. */
export const isEastAsian = (text: string): boolean => FREE.test(text)

/** The cells of a text that runs down with upright letters. Those of one word are together. */
export function stacked(text: string, accents: readonly Accent[]): Cell[][] {
  const groups: Cell[][] = []
  let open = false
  for (const { words, look } of pieces(text, accents)) for (const part of words.split(/(\s+)/)) {
    if (!part) continue
    if (/^\s/.test(part)) { groups.push([{ words: part, ...(look && { look }), space: true }]); open = false; continue }
    for (const { segment } of (letters ??= new Intl.Segmenter()).segment(part)) {
      const cell = { words: segment, ...(look && { look }), space: false }, free = isEastAsian(segment)
      if (open && !free) groups.at(-1)!.push(cell)
      else groups.push([cell])
      open = !free
    }
  }
  return groups
}
