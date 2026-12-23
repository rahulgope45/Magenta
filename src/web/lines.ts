/** The middle of a word's first and last part, from the top of the text, and the line the author wrote it on. */
export type Word = { start: number; end: number; paragraph: number }

/** How many lines there are down to the last word, and whether that word is alone because the text wrapped. */
export function lines(words: Word[], lineHeight: number): { lines: number; lastWordAlone: boolean } {
  // A middle, because letters can be higher or lower than their line.
  const line = (middle: number) => Math.floor(middle / lineHeight), last = words.at(-1), before = words.at(-2)
  if (!last || !(lineHeight > 0)) return { lines: 0, lastWordAlone: false }
  return {
    // The app refuses a number that is too large. A line can be a thousandth of a pixel high.
    lines: Math.min(1e6, Math.max(1, line(last.end) + 1)),
    lastWordAlone: before?.paragraph === last.paragraph && line(last.start) === line(last.end) && line(before.end) < line(last.start),
  }
}
