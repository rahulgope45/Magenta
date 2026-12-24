import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Gradient } from './generated/Gradient.ts'
import { add, css, drop, line, shift, turnInto } from './gradient.ts'

const tokens = { brand: '#D6006C' }
const stops = [{ at: 0, color: '$brand' }, { at: 1, color: '#FFFFFF00' }]
const linear: Gradient = { type: 'linear', angle: 90, stops }
const radial: Gradient = { type: 'radial', x: 0.25, y: 0.5, radius: 0.75, stops }

test('a fill is CSS, without the names of tokens', () => {
  assert.equal(css(tokens, '$brand'), '#D6006C')
  assert.equal(css(tokens, linear), 'linear-gradient(90deg, #D6006C 0%, #FFFFFF00 100%)')
  assert.equal(css(tokens, radial), 'radial-gradient(75% 75% at 25% 50%, #D6006C 0%, #FFFFFF00 100%)')
  assert.equal(css(tokens, undefined), undefined)
})

const round = (points: number[][]) => points.map((point) => point.map((n) => Math.round(n * 100) / 100 + 0))
test('a gradient in a vector runs along the same line as in CSS', () => {
  assert.deepEqual(round(line(180, 100, 50)), [[50, 0], [50, 50]])
  assert.deepEqual(round(line(90, 100, 50)), [[0, 25], [100, 25]])
  assert.deepEqual(round(line(0, 100, 50)), [[50, 50], [50, 0]])
  // From corner to corner in a square, and further than the box in others.
  assert.deepEqual(round(line(135, 100, 100)), [[0, 0], [100, 100]])
})

test('a color becomes a gradient that starts with it, and can be seen', () => {
  for (const color of ['$brand', '#3366CC', '#FFFFFF', '#000000', '#808080']) {
    const made = turnInto(tokens, color, 'linear') as Gradient
    assert.equal(made.type, 'linear')
    assert.equal(made.stops[0]!.color, color)
    assert.notEqual(css(tokens, made.stops[1]!.color), css(tokens, color))
  }
  assert.equal((turnInto(tokens, undefined, 'radial') as Gradient).stops.length, 2)
})
test('its transparency stays', () => {
  assert.match(String((turnInto(tokens, '#3366CC80', 'linear') as Gradient).stops[1]!.color), /^#.{6}80$/)
})
test('another type keeps the stops, and a color is the first of them', () => {
  assert.deepEqual(turnInto(tokens, linear, 'radial'), { type: 'radial', x: 0.5, y: 0.5, radius: 0.5, stops })
  assert.deepEqual(turnInto(tokens, radial, 'linear'), { type: 'linear', angle: 180, stops })
  assert.equal(turnInto(tokens, linear, 'color'), '$brand')
  assert.equal(turnInto(tokens, linear, 'linear'), linear)
})

test('a new stop has the color that was there', () => {
  const [made, place] = add(tokens, [{ at: 0, color: '#000000' }, { at: 0.5, color: '#FF0000' }, { at: 1, color: '#FFFFFF00' }], 0.25)
  assert.deepEqual([made[1], place, made.length], [{ at: 0.25, color: '#800000' }, 1, 4])
  assert.deepEqual(add(tokens, [{ at: 0.4, color: '$brand' }, { at: 1, color: '#FFFFFF' }], 0.1)[0][0], { at: 0.1, color: '#D6006C' })
  assert.deepEqual(add(tokens, [{ at: 0, color: '#FFFFFF' }, { at: 0.6, color: '$brand' }], 0.9)[0][2], { at: 0.9, color: '#D6006C' })
})
test('there are never more than eight stops, or fewer than two', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ at: i / 7, color: '#000000' }))
  assert.equal(add(tokens, many, 0.5)[0], many)
  assert.equal(drop(stops, 0), stops)
  assert.equal(drop(many, 3).length, 7)
})
test('a stop stays between the ones next to it', () => {
  const three = [{ at: 0.1, color: '#000000' }, { at: 0.5, color: '#FF0000' }, { at: 0.8, color: '#FFFFFF' }]
  const at = (i: number, to: number) => shift(three, i, to)[i]!.at
  assert.deepEqual([at(1, 0.3), at(1, 0), at(1, 1), at(0, -1), at(2, 2)], [0.3, 0.1, 0.8, 0, 1])
  assert.equal(at(1, 0.333333), 0.333)
})
