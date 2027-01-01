import assert from 'node:assert/strict'
import { test } from 'node:test'
import { covered } from './covered.ts'

const box = { x: 100, y: 50, w: 200, h: 40 }

test('what is covered of a box is given as few boxes', () => {
  assert.deepEqual(covered(box, () => false), [])
  assert.deepEqual(covered(box, () => true), [[100, 50, 200, 40]])
  const left = covered(box, (x) => x < 200)
  assert.deepEqual(left, [[100, 50, 100, 40]])
  // Something round has a box for each row.
  const round = covered(box, (x, y) => Math.hypot(x - 200, y - 70) < 20), area = round.reduce((all, [, , w, h]) => all + w * h, 0)
  assert.ok(round.length > 4 && Math.abs(area / (Math.PI * 400) - 1) < 0.1, `${round.length}, ${area}`)
})
test('two parts of a row are two boxes', () => {
  assert.deepEqual(covered(box, (x) => x < 150 || x > 250), [[100, 50, 50, 40], [250, 50, 50, 40]])
})
test('a long text takes no longer than a word', () => {
  let asked = 0
  covered({ x: 0, y: 0, w: 5000, h: 20_000 }, () => { asked++; return true })
  assert.ok(asked <= 2000, `${asked}`)
  assert.deepEqual(covered({ x: 0, y: 0, w: 0, h: 20 }, () => true), [])
})
