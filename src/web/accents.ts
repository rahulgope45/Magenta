import type { Accent } from './generated/Accent.ts'

/** How the words of an accent differ from the rest of the text. */
export type Look = Omit<Accent, 'words' | 'nth'>
/** Some letters of a text, by their places in the string. */
export type Range = { start: number; end: number }
/** `gone` are the words it had, when they were deleted. */
type Placed = Range & { look: Look; gone?: string }

/** Who hears what happens in a field while a text is written in it. */
export type Writing = {
  /** Which part of the text is selected. */
  mark: (text: string, range: Range) => void
  /** The text after each change, where the cursor is, and whether typing was undone or redone. */
  typing: (text: string, caret: number, history: boolean) => void
  /** Nothing is typed yet, or it was given up. */
  fresh: () => void
}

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
/** The letters that a text begins with. */
const word = (text: string) => /^[\p{L}\p{N}\p{M}]*/u.exec(text)![0].length

/**
 * Where accents are after someone typed in a text. They stay on their words, also when those are changed. `caret` is
 * where the cursor is then, which says what was typed when the same letters are next to it. One whose words alone were
 * deleted keeps its place without any, for what is typed there next. It goes away when more than its words is replaced.
 */
function shifted(old: string, next: string, placed: readonly Placed[], caret = next.length): Placed[] {
  const shorter = Math.min(old.length, next.length)
  let from = 0, rest = 0
  const back = (most: number) => { while (rest < most && old[old.length - 1 - rest] === next[next.length - 1 - rest]) rest++ }
  // What is after the cursor was not typed.
  back(Math.min(shorter, next.length - caret))
  while (from < shorter - rest && old[from] === next[from]) from++
  back(shorter - from)
  // Many symbols are two halves, and two of them can have the same first or last one.
  if (/[\uD800-\uDBFF]/.test(old[from - 1] ?? '')) from--
  if (/[\uDC00-\uDFFF]/.test(old[old.length - rest] ?? '')) rest--
  // What was between these two is what was typed over.
  const until = old.length - rest, now = next.length - rest, by = now - until
  return placed.flatMap(({ start, end, look, gone }) => {
    if (start === end && start >= from && start <= until) {
      if (from < until) return []
      const typed = next.slice(from, now), at = gone ? typed.indexOf(gone) : -1
      const place = at < 0 ? { start: from, end: from + word(typed) } : { start: from + at, end: from + at + gone!.length }
      return { ...place, look, ...(place.start === place.end && gone && { gone }) }
    }
    let first = start >= until ? start + by : Math.min(start, from), last = start >= until || end >= until && end > from ? end + by : Math.min(end, from)
    if (start < until && end > from) {
      if (start > from) first = now
      // It is still there if its words are, whatever was typed on both sides of it.
      const low = Math.min(start, from), words = old.slice(start, end), there = [...starts(next.slice(low, Math.max(end, until) + by), words)]
      const at = there[[...starts(old.slice(low), words)].indexOf(start - low)] ?? there.at(-1)
      if (at !== undefined) { first = low + at; last = first + words.length }
      else if (from <= start && end <= until && (from < start || end < until)) return []
    }
    // Letters typed at the end of a word belong to it.
    if (last >= from && last < now && isLetter(old[end - 1]) && !isLetter(old[end])) last += word(next.slice(last, now))
    if (start < end && last <= first) return { start: first, end: first, look, gone: old.slice(start, end) }
    return { start: first, end: Math.max(first, last), look, ...(gone && { gone }) }
  })
}

/** The accents for places that were moved, without those that have no words any more or came to lie over another. */
function trimmed(text: string, placed: readonly Placed[]): Accent[] {
  const kept: Placed[] = []
  for (const next of [...placed].sort((a, b) => a.start - b.start)) {
    if (next.start < next.end && next.start >= (kept.at(-1)?.end ?? 0)) kept.push(next)
  }
  return named(text, kept)
}

/** How many texts are remembered while typing, for when it is undone. */
const REMEMBERED = 200

/** Follows the accents of a text while someone types in it. */
export function typist(text: string, accents: readonly Accent[]) {
  const saved = places(text, accents), seen = new Map<string, Placed[]>()
  let now = text, placed = saved
  return {
    typed(next: string, caret: number, history = false) {
      // The text as it was saved has the accents that were saved. Undoing brings back those from before, also of words that were gone.
      placed = next === text ? saved : (history && seen.get(next)) || shifted(now, next, placed, caret)
      now = next
      if (!saved.length) return
      seen.delete(next)
      seen.set(next, placed)
      if (seen.size > REMEMBERED) seen.delete(seen.keys().next().value!)
    },
    /** Those of the text that was typed last. Null for any other text. */
    accents: (next: string): Accent[] | null => (next === now ? trimmed(now, placed) : null),
  }
}

/** The accents of a text after it was changed, when nobody saw how. */
export const moved = (old: string, next: string, accents: readonly Accent[]): Accent[] => trimmed(next, shifted(old, next, places(old, accents)))
