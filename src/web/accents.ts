import type { Accent } from './generated/Accent.ts'

/** How the words of an accent differ from the rest of the text. */
export type Look = Omit<Accent, 'words' | 'nth'>
/** Some letters of a text, by their places in the string. */
export type Range = { start: number; end: number }
type Placed = Range & { look: Look }

/** Where words start. One place can be inside another, as in Rust. */
function* starts(text: string, words: string): Generator<number> {
  for (let at = text.indexOf(words); words && at >= 0; at = text.indexOf(words, at + 1)) yield at
}

/** Where the accents are, in the order of the text. */
export function places(text: string, accents: readonly Accent[]): Placed[] {
  const placed = accents.flatMap(({ words, nth, ...look }) => {
    const start = [...starts(text, words)][nth - 1]
    return start === undefined ? [] : [{ start, end: start + words.length, look }]
  })
  return placed.sort((a, b) => a.start - b.start)
}

/** The accents for places in a text. Neighbors that look the same become one, and what looks like the rest is left out. */
function named(text: string, placed: readonly Placed[]): Accent[] {
  const joined: Placed[] = []
  for (const next of placed) {
    const last = joined.at(-1)
    if (next.start >= next.end || !Object.keys(next.look).length) continue
    if (last && last.end === next.start && same(last.look, next.look)) last.end = next.end
    else joined.push({ ...next })
  }
  return joined.map(({ start, end, look }) => {
    const words = text.slice(start, end)
    return { words, nth: [...starts(text, words)].indexOf(start) + 1, ...look }
  })
}

const KEYS = ['font', 'weight', 'italic', 'color'] as const satisfies (keyof Look)[]
const same = (a: Look, b: Look) => KEYS.every((key) => a[key] === b[key])

/** A text cut where its look changes. */
export function pieces(text: string, accents: readonly Accent[]): { words: string; look?: Look }[] {
  const all: { words: string; look?: Look }[] = []
  let from = 0
  for (const { start, end, look } of places(text, accents)) {
    if (start > from) all.push({ words: text.slice(from, start) })
    all.push({ words: text.slice(start, end), look })
    from = end
  }
  if (from < text.length) all.push({ words: text.slice(from) })
  return all
}

/** Changes how some letters look. Null for a property is as in the rest of the text. */
export function paint(text: string, accents: readonly Accent[], range: Range, change: { [key in keyof Look]: unknown }): Accent[] {
  const old = places(text, accents)
  const cuts = [...new Set([range.start, range.end, ...old.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b)
  return named(text, cuts.slice(1).map((end, i) => {
    const start = cuts[i]!, look = old.find((place) => place.start <= start && end <= place.end)?.look ?? {}
    if (start < range.start || end > range.end) return { start, end, look }
    // Rust checks what is saved.
    return { start, end, look: Object.fromEntries(Object.entries({ ...look, ...change }).filter(([, value]) => value !== null && value !== undefined)) as Look }
  }))
}

const isLetter = (letter: string | undefined) => !!letter && /[\p{L}\p{N}\p{M}]/u.test(letter)

/** The accents of a text after someone typed in it. They stay on their words, also when those are changed. */
export function moved(old: string, next: string, accents: readonly Accent[]): Accent[] {
  const shorter = Math.min(old.length, next.length)
  let from = 0, rest = 0
  while (from < shorter && old[from] === next[from]) from++
  while (rest < shorter - from && old[old.length - 1 - rest] === next[next.length - 1 - rest]) rest++
  // Many symbols are two halves, and two of them can have the same first or last one.
  if (/[\uD800-\uDBFF]/.test(old[from - 1] ?? '')) from--
  if (/[\uDC00-\uDFFF]/.test(old[old.length - rest] ?? '')) rest--
  // What was between these two is what was typed over.
  const until = old.length - rest, now = next.length - rest, by = now - until
  const before = old.slice(from, until), after = next.slice(from, now)
  return named(next, places(old, accents).map(({ start, end, look }) => {
    let first = start >= until ? start + by : start <= from ? start : now
    let last = end >= until && end > from ? end + by : Math.min(end, from)
    if (start >= from && end <= until) {
      // More than one thing changed at once, on both sides of it. It is still there if its words are.
      const words = old.slice(start, end), nth = [...starts(before, words)].indexOf(start - from), there = [...starts(after, words)]
      const at = there[nth] ?? there.at(-1)
      if (at !== undefined) { first = from + at; last = first + words.length }
    }
    // Letters typed at the end of a word belong to it.
    if (last >= from && last < now && isLetter(old[end - 1]) && !isLetter(old[end])) last += /^[\p{L}\p{N}\p{M}]*/u.exec(next.slice(last))![0].length
    return { start: first, end: last, look }
  }))
}
