import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stacked } from './upright.ts'

const read = (text: string, accents: Parameters<typeof stacked>[1] = []) => stacked(text, accents).map((group) => group.map(({ words, look }) => (look ? `${words}*` : words)))

test('the letters of a word stay together, and the spaces between are as they were', () => {
  assert.deepEqual(read('Hi you\n all'), [['H', 'i'], [' '], ['y', 'o', 'u'], ['\n '], ['a', 'l', 'l']])
  assert.deepEqual(read(''), [])
})
test('what looks like one letter is one', () => {
  assert.deepEqual(read('e\u0301👩‍🚀!'), [['e\u0301', '👩‍🚀', '!']])
})
test('an accent in the middle of a word does not break it', () => {
  assert.deepEqual(read('One two', [{ words: 'ne t', nth: 1, weight: 700 }]), [['O', 'n*', 'e*'], [' *'], ['t*', 'w', 'o']])
})
test('a line of Japanese or Chinese can end after any letter', () => {
  assert.deepEqual(read('日本ー、ab'), [['日'], ['本'], ['ー'], ['、'], ['a', 'b']])
})
test('all of the text is there, in order, because it is measured by its letters', () => {
  const text = ' A b\t日 c\n'
  assert.equal(stacked(text, []).flat().map(({ words }) => words).join(''), text)
})
