import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Gradient } from './generated/Gradient.ts'
import { add, aim, css, drop, ends, even, line, shift, turnInto } from './gradient.ts'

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

const two = (angle: number, from = 0, to = 1): Gradient => ({ type: 'linear', angle, stops: [{ at: from, color: '#000000' }, { at: to, color: '#FFFFFF' }] })
test('the ends are where the first and last color are', () => {
  assert.deepEqual(round(ends(two(180), 100, 50)), [[50, 0], [50, 50]])
  assert.deepEqual(round(ends(two(90, 0.25, 0.75), 100, 50)), [[25, 25], [75, 25]])
  assert.deepEqual(round(ends(radial, 200, 100)), [[50, 50], [200, 50]])
})
test('an end goes to the pointer, and the other one stays', () => {
  const box = [100, 100] as const
  for (const [end, to] of [[1, [100, 50]], [1, [80, 90]], [0, [10, 20]]] as const) {
    const before = ends(two(180), ...box), after = ends(aim(two(180), end, to, ...box), ...box)
    // The colors are the same on a line across, so only how far along they are counts.
    const [a, b] = after, long = Math.hypot(b[0] - a[0], b[1] - a[1]), along = [(b[0] - a[0]) / long, (b[1] - a[1]) / long] as const
    const off = (p: readonly number[], q: readonly number[]) => Math.abs((p[0]! - q[0]!) * along[0] + (p[1]! - q[1]!) * along[1])
    assert.ok(off(after[end], to) < 1 && off(after[1 - end]!, before[1 - end]!) < 1, `${end} to ${to}: ${after}`)
  }
})
test('the angle is whole, and comes to a stop at straight and diagonal lines', () => {
  const angle = (to: [number, number]) => (aim(two(180), 1, to, 100, 100) as { angle: number }).angle
  assert.deepEqual([angle([52, 100]), angle([48, 100]), angle([100, 51]), angle([20, 100])], [180, 180, 135, 197])
})
test('the colors in between keep their share', () => {
  const three: Gradient = { type: 'linear', angle: 180, stops: [{ at: 0, color: '#000000' }, { at: 0.25, color: '#FF0000' }, { at: 1, color: '#FFFFFF' }] }
  assert.deepEqual(aim(three, 1, [50, 40], 100, 100).stops.map(({ at }) => at), [0, 0.1, 0.4])
})
test('an end stays in reach, and not on top of the other', () => {
  assert.deepEqual(aim(two(180), 1, [50, 900], 100, 100), two(180))
  assert.deepEqual(aim(two(180), 1, [50, 0], 100, 100), two(180))
})
test('a round gradient has a middle and an edge to drag', () => {
  assert.deepEqual(aim(radial, 0, [100, 25], 200, 100), { ...radial, x: 0.5, y: 0.25 })
  assert.deepEqual(aim(radial, 1, [150, 80], 200, 100), { ...radial, radius: 0.5 })
  assert.deepEqual(aim(radial, 1, [50, 50], 200, 100), { ...radial, radius: 0.01 })
})

test('a gradient with room around it looks the same in the box', () => {
  assert.equal(css(tokens, { ...linear, angle: 90 }, '1em'), 'linear-gradient(90deg, #D6006C calc(1em + 0 * (100% - 2em)), #FFFFFF00 calc(1em + 1 * (100% - 2em)))')
  assert.match(css(tokens, { ...linear, angle: 45 }, '1em')!, /#D6006C calc\(1\.4142em \+ 0 \* \(100% - 2\.8284em\)\)/)
  assert.equal(css(tokens, radial, '1em'),
    'radial-gradient(calc(0.75 * (100% - 2em)) calc(0.75 * (100% - 2em)) at calc(1em + 0.25 * (100% - 2em)) calc(1em + 0.5 * (100% - 2em)), #D6006C 0%, #FFFFFF00 100%)')
})
test('a vector mixes colors as CSS does', () => {
  const stop = (at: number, color: string) => ({ at, color })
  // Equally clear colors need nothing in between.
  assert.deepEqual(even(tokens, [stop(0, '$brand'), stop(1, '#FFFFFF')]), [stop(0, '#D6006C'), stop(1, '#FFFFFF')])
  // A clear end has no color of its own, on either side.
  assert.deepEqual(even(tokens, [stop(0, '#FFFFFF'), stop(0.5, '#00000000'), stop(1, '$brand')]),
    [stop(0, '#FFFFFF'), stop(0.5, '#FFFFFF00'), stop(0.5, '#D6006C00'), stop(1, '#D6006C')])
  const mixed = even(tokens, [stop(0, '#FF0000'), stop(1, '#0000FF80')]), middle = mixed.find(({ at }) => at === 0.5)!
  assert.deepEqual([mixed.length, middle.color], [9, '#AA0055C0'])
})
test('a color that was refused does not stop the panel', () => {
  assert.equal(css(tokens, null as unknown as undefined), undefined)
  assert.equal(add(tokens, [{ at: 0, color: '#f' }, { at: 1, color: '#FFFFFF' }], 0.5)[0].length, 3)
})
