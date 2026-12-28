import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { VectorNode } from './generated/VectorNode.ts'
import { drawn, looked, simplified, usable, type Dot } from './pen.ts'

type Vector = VectorNode & { type: string }
const look = { color: '#D6006C', size: 4 }
/** A hand that goes along these points, `step` milliseconds for each. */
const hand = (points: [number, number][], step = 8): Dot[] => points.map(([x, y], i) => ({ x, y, t: i * step }))
const pencil = (dots: Dot[], more = {}) => drawn('pencil', 'pencil', dots, { ...look, ...more }) as Vector
/** Every number in a path. */
const numbers = (path: string) => [...path.matchAll(/-?[\d.]+/g)].map(([n]) => Number(n))
/** A shaky wave, with a point for every pixel. */
const wave = (n = 400) => hand(Array.from({ length: n }, (_, i) => [i, 50 + 30 * Math.sin(i / 25) + (i % 2 ? 0.4 : -0.4)]))

test('points that say nothing new are left out', () => {
  assert.deepEqual(simplified(hand([[0, 0], [5, 0.1], [10, 0], [10, 10]]), 0.5).map(({ x, y }) => [x, y]), [[0, 0], [10, 0], [10, 10]])
  assert.deepEqual(simplified(hand([[0, 0], [5, 3], [10, 0]]), 0.5).length, 3)
  assert.deepEqual(simplified(hand([[3, 3]]), 0.5).length, 1)
  // One that comes back to where it began is not a point.
  assert.ok(simplified(hand([[0, 0], [10, 0], [10, 10], [0, 0]]), 0.5).length >= 4)
})
test('a pencil line is a vector with a stroke that ends round', () => {
  const { type, name, id, stroke, strokeWidth, strokeCap, fill } = pencil(hand([[10, 10], [30, 40], [60, 20]]))
  assert.deepEqual({ type, name, id, stroke, strokeWidth, strokeCap, fill }, { type: 'vector', name: 'Pencil', id: 'pencil', stroke: '#D6006C', strokeWidth: 4, strokeCap: 'round', fill: undefined })
})
test('its box holds all of it, with the thickness, in whole pixels', () => {
  const { x, y, w, h, viewBox, path } = pencil(hand([[10.4, 10], [50, 10], [90.2, 10]]))
  assert.deepEqual([x, y, w, h], [8, 8, 85, 4])
  assert.deepEqual(viewBox, [0, 0, 85, 4])
  assert.ok(path.startsWith('M2.4 2'), path)
})
test('a long line becomes a short path that stays close to the hand', () => {
  const dots = wave(), node = pencil(dots), { path, y } = node
  assert.ok(path.length < 1200, `${path.length} characters`)
  // Its curves go through the points that are left.
  const ends = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=C|$)/g)].map(([, px, py]) => [Number(px) + (node.x as number), Number(py) + (y as number)])
  assert.ok(ends.length > 5)
  for (const [px, py] of ends) assert.ok(Math.abs(py! - (50 + 30 * Math.sin(px! / 25))) < 1.5, `${px} ${py}`)
})
test('thousands of points are quick', () => {
  const dots = wave(8000)
  // The best of a few, because the computer can be busy with something else.
  const times = Array.from({ length: 5 }, () => { const start = performance.now(); pencil(dots); return performance.now() - start })
  assert.ok(Math.min(...times) < 150, times.join(' '))
})
test('one press makes a dot', () => {
  const { x, y, w, h, path } = pencil(hand([[20, 20]]))
  assert.deepEqual([x, y, w, h, path], [18, 18, 4, 4, 'M2 2h.01'])
})
test('a brush line is an outline that is filled', () => {
  const node = drawn('brush', 'brush-2', wave(200), { ...look, size: 20 }) as Vector
  assert.deepEqual([node.type, node.name, node.fill, node.stroke, node.fillRule], ['vector', 'Brush 2', '#D6006C', undefined, 'nonzero'])
  assert.ok(node.path.endsWith('Z'), node.path)
  assert.ok(numbers(node.path).every(Number.isFinite))
  assert.ok(node.path.length < 2500, `${node.path.length} characters`)
})
test('a brush is thin where the hand is fast, and thick where it is slow', () => {
  const across = (step: number) => (drawn('brush', 'b', hand(Array.from({ length: 60 }, (_, i) => [i * 5, 100]), step), { ...look, size: 20 }) as Vector).h as number
  const slow = across(60), fast = across(2)
  assert.ok(slow >= 18 && slow <= 21, `slow ${slow}`)
  assert.ok(fast < 12 && fast >= 4, `fast ${fast}`)
})
test('the hand is as fast when the canvas is zoomed out', () => {
  const dots = (scale: number) => hand(Array.from({ length: 60 }, (_, i) => [i * 5 * scale, 100]), 4)
  const at = (scale: number) => (drawn('brush', 'b', dots(scale), { ...look, size: 20 }, 1 / scale) as Vector).h as number
  assert.ok(Math.abs(at(1) - at(4)) <= 2, `${at(1)} ${at(4)}`)
})
test('a brush dot is round', () => {
  const { w, h, path } = drawn('brush', 'b', hand([[20, 20]]), { ...look, size: 20 }) as Vector
  assert.equal(w, h)
  assert.ok((w as number) >= 14 && (w as number) <= 22, String(w))
  assert.ok(path.endsWith('Z'))
})
test('the color and size are kept as they are typed, or it says what is wrong', () => {
  const tokens = { brand: '#D6006C', gap: 8 }
  assert.deepEqual(looked(look, 'color', '#112233', tokens), { color: '#112233', size: 4 })
  assert.deepEqual(looked(look, 'color', '$brand', tokens), { color: '$brand', size: 4 })
  assert.deepEqual(looked(look, 'size', 12.5, tokens), { color: '#D6006C', size: 12.5 })
  for (const [key, value] of [['color', 'red'], ['color', '$gap'], ['color', '$none'], ['color', null], ['size', 0], ['size', -1], ['size', 'x'], ['size', 1000], ['size', null]] as const) {
    assert.match(String(looked(look, key, value, tokens)), key === 'color' ? /#D6006C/ : /0\.5 to 200/, `${key} ${value}`)
  }
})
test('a color that an agent took away, or made a number, becomes the usual one', () => {
  const own = { color: '$brand', size: 9 }
  assert.deepEqual(usable('brush', own, { brand: '#D6006C' }), own)
  assert.deepEqual(usable('brush', { ...own, color: '#112233' }, {}), { color: '#112233', size: 9 })
  for (const tokens of [{}, { brand: 8 }] as Record<string, number>[]) assert.deepEqual(usable('brush', own, tokens), { color: '#1A1A1A', size: 9 })
})
