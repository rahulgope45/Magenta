import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blurred, clear, rounds, shrink } from './glass.ts'

const at = (x: number, glass = 0) => ({ box: { x, y: 0, w: 100, h: 100 }, glass })

const all = { x: -1000, y: -1000, w: 5000, h: 5000 }
const glass = (...layers: Parameters<typeof rounds>[0]) => rounds(layers, all).map((round) => round.glass)

test('glass next to each other shares one picture, without the glass itself', () => {
  assert.deepEqual(rounds([at(0), at(0, 10), at(200, 10), at(400, 10)], all), [{ glass: [1, 2, 3], hide: [1, 2, 3] }])
})
test('glass on glass takes a picture for each level', () => assert.deepEqual(glass(at(0, 10), at(50, 10), at(80, 10)), [[0], [1], [2]]))
test('pages next to each other share their pictures', () => {
  assert.deepEqual(glass(at(0), at(0, 10), at(10, 10), at(500), at(500, 10), at(510, 10)), [[1, 4], [2, 5]])
})
test('what is over one glass and behind another cannot be in the same picture', () => {
  // The one in the middle covers a part of both.
  assert.deepEqual(glass(at(0, 10), at(90), at(180, 10)), [[0], [2]])
  assert.deepEqual(rounds([at(0, 10), at(90)], all), [{ glass: [0], hide: [0, 1] }])
})
test('glass spreads what is just next to it', () => {
  assert.deepEqual(glass(at(0, 10), at(90), at(205, 10)), [[0], [2]])
  assert.deepEqual(glass(at(0, 10), at(90), at(215, 10)), [[0, 2]])
})
test('a very high pile of glass still ends', () => {
  const pile = rounds(Array.from({ length: 100 }, () => at(0, 10)), all)
  assert.deepEqual([pile.length, pile.flatMap((round) => round.glass).length], [40, 100])
})
test('glass outside the picture is left out', () => assert.deepEqual(rounds([at(0, 10), at(500, 10)], { x: 0, y: 0, w: 300, h: 300 }).map((r) => r.glass), [[0]]))
test('a design without glass takes no picture', () => assert.deepEqual(glass(at(0), at(0)), []))
test('only a picture that is blurred enough gets smaller', () => {
  assert.deepEqual([1, 4, 6, 8, 100].map(shrink), [1, 2, 3, 4, 4])
})

test('a blur spreads as far as asked, keeps the light, and leaves one color alone', () => {
  const side = 61, dot = new Uint8ClampedArray(side * side * 4), middle = (side * side - 1) / 2
  // A line, because a single pixel would round away.
  for (let y = 0; y < side; y++) dot[(y * side + 30) * 4] = 255
  for (const blur of [2, 5, 8]) {
    const row = [...blurred(dot, side, blur).slice(30 * side * 4, 31 * side * 4)].filter((_, i) => i % 4 === 0), sum = row.reduce((a, b) => a + b)
    const spread = Math.sqrt(row.reduce((all, light, x) => all + light * (x - 30) ** 2, 0) / sum)
    assert.ok(Math.abs(spread - blur) < 0.35, `${blur} spreads ${spread}`)
    assert.ok(Math.abs(sum - 255) < 26, `${blur} keeps ${sum}`)
  }
  assert.equal(blurred(dot, side, 0.1)[middle * 4], 255)
  const plain = new Uint8ClampedArray(20 * 10 * 4).fill(90)
  assert.deepEqual(blurred(plain, 20, 6), plain)
})
test('what can be seen through keeps its own color once it is blurred', () => {
  // Half of a red at half strength, as WebKit gives it: multiplied by the opacity.
  assert.deepEqual([...clear(new Uint8ClampedArray([64, 0, 0, 64, 10, 20, 30, 255, 0, 0, 0, 0]))], [255, 0, 0, 64, 10, 20, 30, 255, 0, 0, 0, 0])
})
