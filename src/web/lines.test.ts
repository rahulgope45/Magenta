import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lines } from './lines.ts'

/** Words as "line.paragraph", in lines of 20 px. "0-1.0" starts on the first line and ends on the second. */
const read = (text: string) => lines(text.split(' ').filter(Boolean).map((word) => {
  const [on, paragraph] = word.split('.'), [start, end = start] = on!.split('-')
  return { start: Number(start) * 20 + 10, end: Number(end) * 20 + 10, paragraph: Number(paragraph) }
}), 20)

test('counts the lines down to the last word', () => {
  assert.deepEqual(read(''), { lines: 0, lastWordAlone: false })
  assert.deepEqual(read('0.0'), { lines: 1, lastWordAlone: false })
  assert.deepEqual(read('0.0 0.0 1.0 1.0'), { lines: 2, lastWordAlone: false })
  assert.deepEqual(read('2.2 2.2'), { lines: 3, lastWordAlone: false }, 'empty lines above take room too')
})
test('finds a last word that is alone because the text wrapped', () => {
  assert.equal(read('0.0 0.0 1.0 1.0 2.0').lastWordAlone, true)
  assert.equal(read('0.0 1.0').lastWordAlone, true)
  assert.equal(read('0.0 0.0 1.1').lastWordAlone, false, 'the author started a new line')
  assert.equal(read('0.0 0.0 1.1 1.1 2.1').lastWordAlone, true)
  assert.equal(read('0.0 0-1.0').lastWordAlone, false, 'only a part of the word is there')
})
test('a word that is a little higher or lower is on the same line', () => {
  const words = [{ start: 8, end: 8, paragraph: 0 }, { start: 13, end: 13, paragraph: 0 }]
  assert.deepEqual(lines(words, 20), { lines: 1, lastWordAlone: false })
})
test('letters of no size are no lines', () => {
  assert.deepEqual(lines([{ start: 0, end: 0, paragraph: 0 }], 0), { lines: 0, lastWordAlone: false })
})
