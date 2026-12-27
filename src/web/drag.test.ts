import assert from 'node:assert/strict'
import { test } from 'node:test'
import { between, around, dropIndex, dropLine, far, moved, resized, tips, together, turned, type Box, type Point } from './drag.ts'

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h })
const right = { x: 1, y: 0 } as const, topLeft = { x: -1, y: -1 } as const, bottomRight = { x: 1, y: 1 } as const

test('a press that hardly moves is a click', () => {
  assert.equal(far({ x: 10, y: 10 }, { x: 12, y: 11 }), false)
  assert.equal(far({ x: 10, y: 10 }, { x: 10, y: 7 }), true)
})
test('a layer moves in whole pixels, and only where it moved', () => {
  assert.deepEqual(moved({ x: 0, y: 0 }, { x: 10.4, y: -3.6 }), { x: 10, y: -4 })
  assert.deepEqual(moved({ x: 5, y: 5 }, { x: 0.3, y: 20 }), { y: 25 })
  assert.deepEqual(moved({ x: 10.5, y: 10.5 }, { x: 3, y: 0 }), { x: 14 })
  assert.deepEqual(moved({ x: 10.5, y: 0 }, { x: 0.2, y: -0.2 }), {})
})
test('a layer never gets a position of minus zero', () => {
  assert.ok(Object.is(moved({ x: 5, y: 0 }, { x: -5.2, y: 0 }).x, 0))
})
test('a handle changes only its own side', () => {
  assert.deepEqual(resized(box(10, 10, 100, 50), { x: 20.2, y: 30 }, right), { w: 120 })
  assert.deepEqual(resized(box(10, 10, 100, 50), { x: 20, y: 30 }, bottomRight), { w: 120, h: 80 })
  assert.deepEqual(resized(box(10, 10, 100, 50), { x: 0.4, y: 0 }, bottomRight), {})
})
test('the opposite corner stays where it is', () => {
  assert.deepEqual(resized(box(10, 20, 100, 50), { x: 5, y: -8 }, topLeft), { x: 15, w: 95, y: 12, h: 58 })
  assert.deepEqual(resized(box(10.5, 0, 100, 50), { x: 5, y: 0 }, topLeft), { x: 16, w: 94.5 })
})
test('a layer never gets smaller than a pixel, and is not pushed away', () => {
  assert.deepEqual(resized(box(10, 10, 100, 50), { x: -500, y: 0 }, right), { w: 1 })
  assert.deepEqual(resized(box(10, 10, 100, 50), { x: 500, y: 500 }, topLeft), { x: 109, w: 1, y: 59, h: 1 })
})

const row = [box(0, 0, 100, 20), box(110, 0, 20, 40), box(140, 5, 60, 20)]
test('a layer lands in front of the first one whose middle is ahead', () => {
  const at = (x: number) => dropIndex(row, { x, y: 999 }, 'row')
  assert.deepEqual([-50, 49, 50, 51, 119, 121, 169, 171, 900].map(at), [0, 0, 0, 1, 1, 2, 2, 3, 3])
  const column = [box(0, 0, 10, 100), box(0, 110, 10, 20)]
  assert.deepEqual([10, 60, 130].map((y) => dropIndex(column, { x: 999, y }, 'column')), [0, 1, 2])
  assert.equal(dropIndex([], { x: 5, y: 5 }, 'row'), 0)
})
test('the line is halfway the gap, or at the edge, and as long as the row is high', () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => dropLine(row, i, 'row').x), [0, 105, 135, 200])
  assert.deepEqual(dropLine(row, 1, 'row'), box(105, 0, 0, 40))
  assert.deepEqual(dropLine([box(5, 0, 10, 100), box(0, 110, 30, 20)], 1, 'column'), box(0, 105, 30, 0))
  assert.deepEqual(dropLine([], 0, 'row'), box(0, 0, 0, 0))
})

const near = (a: Point, b: Point, off = 0.02) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) <= off, `${JSON.stringify(a)} is not ${JSON.stringify(b)}`)
test('turning goes clockwise', () => {
  near(around({ x: 10, y: 0 }, { x: 0, y: 0 }, 90), { x: 0, y: 10 })
  near(around({ x: 7, y: 5 }, { x: 5, y: 5 }, 180), { x: 3, y: 5 })
})
test('the opposite corner of a turned layer stays where it is', () => {
  const start = box(10, 20, 100, 50), middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
  for (const angle of [30, 90, -120]) for (const [x, y] of [[1, 1], [-1, -1], [1, 0], [-1, 1]] as const) {
    const now = { ...start, ...resized(start, { x: 21, y: -13 }, { x, y }, angle) }
    // The corner across from the one that is dragged. A side has two of them.
    const across = (b: Box) => around({ x: x < 0 ? b.x + b.w : b.x, y: y < 0 ? b.y + b.h : b.y }, middle(b), angle)
    near(across(now), across(start))
    assert.equal(now.w, 100 + x * 21)
  }
  // Its place has decimals once it was resized, but its size does not.
  assert.equal(resized(box(10.41, 20.09, 100, 50), { x: -24, y: 0 }, { x: -1, y: 0 }, 20).w, 124)
})
test('a turned layer that gets higher as it gets narrower keeps its corner too', () => {
  const start = box(10, 20, 100, 20), middle = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
  for (const x of [1, -1] as const) for (const angle of [90, 30]) {
    const now = { ...start, ...resized(start, { x: -60 * x, y: 0 }, { x, y: 0 }, angle, { w: 40, h: 60 }), h: 60 }
    const corner = (b: Box) => around({ x: x < 0 ? b.x + b.w : b.x, y: b.y }, middle(b), angle)
    assert.equal(now.w, 40)
    near(corner(now), corner(start))
  }
})
test('a layer follows the pointer around its middle, in whole degrees', () => {
  const middle = { x: 100, y: 100 }, from = { x: 100, y: 50 }
  assert.equal(turned(0, middle, from, { x: 160, y: 130 }), 117)
  assert.equal(turned(10, middle, from, { x: 160, y: 130 }), 127)
  assert.equal(turned(170, middle, from, { x: 150, y: 90 }), -111)
})
test('near a straight or diagonal line, it turns to it', () => {
  const at = (degrees: number) => turned(0, { x: 0, y: 0 }, { x: 0, y: -100 }, around({ x: 0, y: -100 }, { x: 0, y: 0 }, degrees))
  assert.deepEqual([2, 43, 88, 182, -46, 20].map(at), [0, 45, 90, 180, -45, 20])
  assert.ok(Object.is(at(-1), 0))
})

test('a line goes from the end that stays to the pointer', () => {
  assert.deepEqual(between({ x: 10, y: 20 }, { x: 110, y: 20 }, 4, 1), { x: 10, y: 18, w: 100, rotation: 0 })
  assert.deepEqual(between({ x: 0, y: 0 }, { x: 0, y: 100 }, 2, 1), { x: -50, y: 49, w: 100, rotation: 90 })
  // 3, 4, 5: its middle is at 15, 20.
  const { rotation, ...box } = between({ x: 0, y: 0 }, { x: 30, y: 40 }, 2, 1)
  assert.deepEqual(box, { x: -10, y: 19, w: 50 })
  assert.equal(rotation, 53.13)
})
test('the left end can be dragged too, and then the right one stays', () => {
  assert.deepEqual(between({ x: 110, y: 20 }, { x: 10, y: 20 }, 4, -1), { x: 10, y: 18, w: 100, rotation: 0 })
  assert.deepEqual(between({ x: 0, y: 0 }, { x: 100, y: 0 }, 2, -1), { x: 0, y: -1, w: 100, rotation: 180 })
})
test('Shift keeps a line straight or diagonal, without moving the other end', () => {
  assert.deepEqual(between({ x: 0, y: 0 }, { x: 100, y: 12 }, 2, 1, true), { x: 0, y: -1, w: 100, rotation: 0 })
  const { w, rotation } = between({ x: 0, y: 0 }, { x: 100, y: 90 }, 2, 1, true)
  assert.deepEqual([w, rotation], [134.35, 45])
})
test('a line is never shorter than a pixel', () => {
  assert.deepEqual(between({ x: 5, y: 5 }, { x: 5, y: 5 }, 2, 1), { x: 5, y: 4, w: 1, rotation: 0 })
})
test('the ends of a line are where it was drawn', () => {
  for (const [from, to] of [[{ x: 3, y: 4 }, { x: 87, y: -40 }], [{ x: 90, y: 10 }, { x: -7, y: 200 }]] as const) {
    const { x, y, w, rotation } = between(from, to, 6, 1), found = tips({ x, y, w, h: 6 }, rotation)
    for (const [is, was] of [[found[0], from], [found[1], to]] as const) assert.ok(Math.hypot(is.x - was.x, is.y - was.y) < 0.05, JSON.stringify([is, was]))
  }
})
test('layers that are dragged together all go equally far, also between whole pixels', () => {
  const [label, box, turned] = [{ x: 20.6, y: 0, degrees: 0 }, { x: 10.4, y: 0, degrees: 0 }, { x: 1.5, y: 2, degrees: 90 }]
  assert.deepEqual(together([label, box], { x: 5.2, y: 0.3 }), [{ x: 25.6 }, { x: 15.4 }])
  assert.deepEqual(together([turned], { x: 5, y: 0 }), [{ y: -3 }])
  assert.deepEqual(together([label], { x: 0.2, y: 0 }), [{}])
})
