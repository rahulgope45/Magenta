import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ALL, pulled, sticks } from './snap.ts'

const frame = { x: 0, y: 0, w: 400, h: 300 }, card = { x: 50, y: 100, w: 100, h: 40 }
const there = sticks([frame, card]), near = { x: 6, y: 6 }
const pull = (box: typeof frame, by: { x: number; y: number }, sides = ALL, reach = near) => pulled(box, by, sides, there, reach)

test('an edge sticks to the nearest edge, on each axis by itself', () => {
  assert.deepEqual(pull({ x: 200, y: 200, w: 30, h: 30 }, { x: -146, y: 0 }).by, { x: -4, y: 0 })
  // The right one to the right one of the card, and the top to its top.
  assert.deepEqual(pull({ x: 200, y: 200, w: 30, h: 30 }, { x: -77, y: -103 }).by, { x: -3, y: 3 })
})
test('from further away nothing happens', () => {
  assert.deepEqual(pull({ x: 200, y: 200, w: 30, h: 30 }, { x: -143, y: 7 }), { by: { x: 0, y: 0 }, lines: [] })
  assert.deepEqual(pull({ x: 200, y: 200, w: 30, h: 30 }, { x: -146, y: 0 }, ALL, { x: 3, y: 3 }).by, { x: 0, y: 0 }, 'also when zoomed in')
})
test('a middle sticks to a middle, but an edge does not', () => {
  assert.deepEqual(pull({ x: 0, y: 200, w: 30, h: 31 }, { x: 183, y: 0 }).by, { x: 2, y: 0 })
  assert.deepEqual(pull({ x: 0, y: 200, w: 70, h: 31 }, { x: 198, y: 0 }).by, { x: 0, y: 0 })
})
test('the line goes along all that is level there', () => {
  assert.deepEqual(pull({ x: 200, y: 200, w: 30, h: 30 }, { x: -146, y: 0 }).lines, [{ x: 50, y: 100, w: 0, h: 130 }])
  assert.deepEqual(pull({ x: 200, y: 200, w: 30, h: 30 }, { x: 0, y: -98 }).lines, [{ x: 50, y: 100, w: 180, h: 0 }])
  const two = sticks([card, { ...card, y: 250 }])
  assert.deepEqual(pulled({ x: 60, y: 180, w: 30, h: 30 }, { x: -9, y: 0 }, ALL, two, near).lines, [{ x: 50, y: 100, w: 0, h: 190 }])
})
test('only the sides that are dragged stick', () => {
  const right = { x: [false, true], y: [false, false] } as const
  // The left one is level with the card already, and stays.
  assert.deepEqual(pull({ x: 50, y: 200, w: 60, h: 30 }, { x: 37, y: 50 }, right), { by: { x: 3, y: 0 }, lines: [{ x: 150, y: 100, w: 0, h: 130 }] })
  assert.deepEqual(pull({ x: 60, y: 200, w: 60, h: 30 }, { x: -8, y: 0 }, { x: [true, false], y: [false, false] }).by, { x: -2, y: 0 })
})
test('a point has no middle', () => {
  assert.deepEqual(pull({ x: 198, y: 200, w: 0, h: 0 }, { x: 0, y: 0 }).by, { x: 0, y: 0 })
  assert.deepEqual(pull({ x: 396, y: 200, w: 0, h: 0 }, { x: 0, y: 0 }).by, { x: 4, y: 0 })
})
test('without neighbors there is nothing to stick to', () => {
  assert.deepEqual(pulled(card, { x: 1, y: 1 }, ALL, sticks([]), near), { by: { x: 0, y: 0 }, lines: [] })
})
