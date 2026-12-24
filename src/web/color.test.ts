import assert from 'node:assert/strict'
import { test } from 'node:test'
import { channels, pick, read, write } from './color.ts'

test('every color comes back as it was', () => {
  for (let n = 0; n < 0x1000000; n += 9973) {
    const hex = `#${n.toString(16).padStart(6, '0').toUpperCase()}`
    assert.equal(write(read(hex)), hex)
  }
})
test('transparency is kept, and left out when there is none', () => {
  for (let a = 0; a < 255; a++) {
    const hex = `#D6006C${a.toString(16).padStart(2, '0').toUpperCase()}`
    assert.equal(write(read(hex)), hex)
  }
  assert.equal(write(read('#d6006cff')), '#D6006C')
})
test('the hue goes around the circle', () => {
  assert.deepEqual(['#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#FF00FF'].map((hex) => read(hex).h), [0, 60, 120, 180, 240, 300])
  assert.equal(write({ h: 360, s: 1, v: 1, a: 1 }), '#FF0000')
})
test('a gray keeps the hue there was, and black its saturation too', () => {
  const before = { h: 200, s: 0.5, v: 0.5, a: 1 }
  assert.deepEqual(read('#808080', before), { h: 200, s: 0, v: 128 / 255, a: 1 })
  assert.deepEqual(read('#000000', before), { h: 200, s: 0.5, v: 0, a: 1 })
})
test('without a color it starts with one where every slider does something', () => {
  assert.equal(write(read('')), '#FF0000')
})
test('red, green and blue are whole numbers, and transparency is a percentage', () => {
  assert.deepEqual(channels(read('#D6006C80')), { r: 214, g: 0, b: 108, a: 50 })
})
test('one number changes only that part of the color', () => {
  const color = read('#D6006C80')
  assert.equal(write(pick(color, 'g', 255)!), '#D6FF6C80')
  assert.equal(write(pick(color, 'a', 100)!), '#D6006C')
})
test('a number that is too large or not whole becomes the nearest that fits', () => {
  const color = read('#D6006C')
  assert.deepEqual([300, -5, 12.6].map((n) => write(pick(color, 'r', n)!)), ['#FF006C', '#00006C', '#0D006C'])
  assert.equal(write(pick(color, 'a', 250)!), '#D6006C')
})
test('what is not a number is refused', () => {
  assert.deepEqual([null, 'red', NaN].map((value) => pick(read('#D6006C'), 'r', value)), [null, null, null])
})
test('what is not a color yet leaves the picker where it was', () => {
  const before = { h: 200, s: 0.5, v: 0.5, a: 1 }
  for (const wrong of ['#', '#f', '#12345', '5', 'red', '#GGGGGG']) assert.deepEqual(read(wrong, before), before)
})
