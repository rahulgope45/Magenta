import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moved, paint, pieces, places, shifted, trimmed } from './accents.ts'
import type { Accent } from './generated/Accent.ts'

const calm: Accent = { words: 'calm', nth: 1, italic: true }
/** The words of each accent, with stars around them where they are in the text. */
const shown = (text: string, accents: Accent[]) => pieces(text, accents).map(({ words, look }) => (look ? `*${words}*` : words)).join('')

test('a text is drawn in pieces, and is whole again when they are put together', () => {
  assert.deepEqual(pieces('Find your calm.', [calm]), [{ words: 'Find your ' }, { words: 'calm', look: { italic: true } }, { words: '.' }])
  assert.equal(shown('calm', [calm]), '*calm*')
  assert.equal(shown('Plain', []), 'Plain')
})
test('nth is the place Rust means: every one counts, also inside another', () => {
  assert.equal(shown('be calm, stay calm', [{ ...calm, nth: 2 }]), 'be calm, stay *calm*')
  assert.deepEqual(places('aaa', [{ words: 'aa', nth: 2, italic: true }]).map(({ start, end }) => [start, end]), [[1, 3]])
})
test('accents are in the order of the text, and one that is not there is not drawn', () => {
  assert.equal(shown('one two', [{ words: 'two', nth: 1, italic: true }, { words: 'one', nth: 1, weight: 700 }, { words: 'six', nth: 1, weight: 700 }]), '*one* *two*')
})

test('selected letters get a look of their own', () => {
  assert.deepEqual(paint('be calm, stay calm', [], { start: 14, end: 18 }, { italic: true }), [{ words: 'calm', nth: 2, italic: true }])
  assert.deepEqual(paint('calm', [calm], { start: 0, end: 4 }, { color: '#112233' }), [{ words: 'calm', nth: 1, italic: true, color: '#112233' }])
})
test('null takes a property back, and the accent with the last one', () => {
  const both = { ...calm, weight: 700 }
  assert.deepEqual(paint('calm', [both], { start: 0, end: 4 }, { weight: null }), [calm])
  assert.deepEqual(paint('calm', [calm], { start: 0, end: 4 }, { italic: null }), [])
})
test('a part of an accent can change alone', () => {
  const some = paint('calm', [calm], { start: 0, end: 1 }, { weight: 700 })
  assert.deepEqual(some, [{ words: 'c', nth: 1, italic: true, weight: 700 }, { words: 'alm', nth: 1, italic: true }])
  assert.deepEqual(paint('calm', some, { start: 0, end: 1 }, { weight: null }), [calm], 'and is one again when it looks the same')
})
test('letters across an accent keep what each had', () => {
  assert.equal(shown('so calm now', paint('so calm now', [calm], { start: 0, end: 5 }, { weight: 700 })), '*so **ca**lm* now')
})

const after = (old: string, next: string, accents = [calm]) => shown(next, moved(old, next, accents))
test('an accent stays on its word while the text around it changes', () => {
  assert.equal(after('Find calm', 'Find your calm today'), 'Find your *calm* today')
  assert.equal(after('Find calm', 'Find your calmer day'), 'Find your *calmer* day', 'and when it changes too')
  assert.equal(after('Find calm', 'calm: find calm', [calm]), 'calm: find *calm*', 'also when the same word comes before it')
})
test('a word that is changed keeps its accent', () => {
  assert.equal(after('be calm now', 'be calmer now'), 'be *calmer* now')
  assert.equal(after('be calm now', 'be balm now'), 'be *balm* now')
  assert.equal(after('be calm now', 'be quiet now'), 'be *quiet* now')
  assert.equal(after('be calm', 'be calm now'), 'be *calm* now', 'but a new word is not a part of it')
  assert.equal(after('calm', 'clalm', [{ words: 'c', nth: 1, italic: true }]), '*c*lalm', 'and neither is the letter after one letter')
})
test('an accent goes away with its word', () => {
  assert.deepEqual(moved('be calm now', 'be now', [calm]), [])
  assert.deepEqual(moved('be calm', '', [calm]), [])
})
test('half a symbol is never left', () => {
  const [accent] = moved('a😀b', 'a😁b', [{ words: '😀', nth: 1, italic: true }])
  assert.equal(accent?.words, '😁')
  for (const { words } of moved('x😀', 'x😁', [{ words: 'x😀', nth: 1, italic: true }])) assert.ok(words.isWellFormed())
})

test('two accents never end up on the same word', () => {
  const both: Accent[] = [calm, { words: 'calm', nth: 2, weight: 700 }]
  assert.equal(moved('a calm b calm c', 'x calm z', both).length, 1)
  assert.equal(moved('so calm, be cal m', 'xo calm! y', [calm, { words: 'cal', nth: 2, weight: 700 }]).length, 1)
})
test('an accent does not grow over what was put in front of it', () => {
  assert.equal(after('my calm', 'my cup is calm'), 'my cup is *calm*')
})

/** Types one change after the other. Each is the text after it and where the cursor is then. */
const typing = (text: string, accents: Accent[], ...changes: [string, number][]) => {
  let old = text, placed = places(text, accents)
  for (const [next, caret] of changes) { placed = shifted(old, next, placed, caret); old = next }
  return shown(old, trimmed(old, placed))
}
test('the cursor says which of two equal words was typed or deleted', () => {
  assert.equal(typing('calm calm', [{ ...calm, nth: 2 }], ['calm', 0]), '*calm*')
  assert.equal(typing('calm calm', [{ ...calm, nth: 2 }], ['calm ', 5]), 'calm ')
  assert.equal(typing('hello', [{ words: 'l', nth: 2, italic: true }], ['helo', 2]), 'he*l*o')
  assert.equal(typing('calm', [calm], ['calm calm', 5]), 'calm *calm*')
})
test('a word that is deleted and written again letter by letter keeps its accent', () => {
  assert.equal(typing('be calm now', [calm], ['be cal now', 6], ['be  now', 3], ['be q now', 4], ['be qu now', 5]), 'be *qu* now')
  assert.equal(typing('be calm now', [calm], ['be  now', 3], ['be now', 2]), 'be now')
})
