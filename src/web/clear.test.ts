import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isClear, isSolidAt, type Alpha } from './clear.ts'

/** Two by two: solid, half clear, clear and solid. */
const alpha: Alpha = { w: 2, h: 2, values: new Uint8ClampedArray([255, 128, 0, 255]) }

test('a part of a photo is solid if nothing shines through it there', () => {
  assert.equal(isClear(alpha, [255, 255, 255, 255]), true)
  // It is looked at in a smaller copy, whose colors are rounded.
  assert.equal(isClear({ w: 2, h: 1, values: new Uint8ClampedArray([254, 255]) }, [255, 255]), false)
  assert.equal(isClear(null, []), false)
})
test('what is clear outside the part in front does not count, such as round corners', () => {
  assert.equal(isClear(alpha, [255, 0, 0, 255]), false)
  // The outline only goes through this pixel.
  assert.equal(isClear(alpha, [255, 1, 0, 255]), true)
})
test('something is only hidden where most of the light is stopped', () => {
  assert.deepEqual([[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].map(([x, y]) => isSolidAt(alpha, x!, y!)), [true, true, false, true])
  assert.equal(isSolidAt(alpha, 1, 1), true)
  // A photo that could not be looked at counts as solid, as a JPEG is.
  assert.equal(isSolidAt(null, 0.5, 0.5), true)
})
