import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import { arrow, inLine, nudged, stepped } from './nudge.ts'
import { grow } from './tree.ts'

const frame = (id: string, children: string[], props = {}) => ({ id, name: id, type: 'frame', layout: 'none', x: 0, y: 0, rotation: 0, children, ...props })
const tree = grow({
  version: 14, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['page', 'row', 'column', 'tilt', 'mix'] }],
  nodes: {
    page: frame('page', ['a', 'b']), a: frame('a', ['in'], { x: 10.5, y: 20 }), in: frame('in', []), b: frame('b', [], { x: 40, y: 50 }),
    row: frame('row', ['r1', 'r2', 'r3'], { layout: 'row' }), r1: frame('r1', []), r2: frame('r2', []), r3: frame('r3', []),
    column: frame('column', ['c1', 'c2'], { layout: 'column' }), c1: frame('c1', []), c2: frame('c2', []),
    mix: frame('mix', ['photo', 'm1', 'badge', 'm2'], { layout: 'row' }), photo: frame('photo', [], { free: true }), m1: frame('m1', []), badge: frame('badge', [], { free: true, x: 5, y: 6 }), m2: frame('m2', []),
    tilt: frame('tilt', ['t'], { rotation: 90 }), t: frame('t', []),
  },
} as unknown as Doc)
const [left, right, up, down] = [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }]

test('knows the arrow keys, and goes further with Shift', () => {
  const key = (key: string, more = {}) => arrow({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...more })
  assert.deepEqual([key('ArrowLeft'), key('ArrowDown'), key('ArrowUp', { shiftKey: true })], [left, down, { x: 0, y: -10 }])
  assert.deepEqual([key('a'), key('ArrowLeft', { ctrlKey: true }), key('ArrowLeft', { altKey: true })], [null, null, null])
})
test('layers go equally far, and only what changes is given', () => {
  assert.deepEqual(nudged(tree, ['a', 'b'], { x: 3, y: 0 }), [{ id: 'a', props: { x: 13.5 } }, { id: 'b', props: { x: 43 } }])
  assert.deepEqual(nudged(tree, ['a'], { x: 0, y: 0 }), [])
})
test('one that is in another goes along with that, and one in a row stays', () => {
  assert.deepEqual(nudged(tree, ['a', 'in', 'r1'], down), [{ id: 'a', props: { y: 21 } }])
})
test('in a turned frame a layer goes where the key points on the screen', () => {
  assert.deepEqual(nudged(tree, ['t'], right), [{ id: 't', props: { y: -1 } }])
})
test('in a row or column a key goes to the next place', () => {
  assert.deepEqual(stepped(tree, ['r1'], right), [{ id: 'r1', parent: 'row', index: 1 }])
  assert.deepEqual(stepped(tree, ['r3'], left), [{ id: 'r3', parent: 'row', index: 1 }])
  assert.deepEqual(stepped(tree, ['c2'], up), [{ id: 'c2', parent: 'column', index: 0 }])
  assert.deepEqual(stepped(tree, ['r1', 'r2'], { x: 10, y: 0 }).map(({ id, index }) => [id, index]), [['r1', 2], ['r2', 2]], 'both go past the third, one after the other')
})
test('nothing happens at the end of a row, across it, or outside one', () => {
  for (const [ids, by] of [[['r1'], left], [['r3'], right], [['r2'], up], [['c1'], right], [['a'], right], [[], right]] as const) assert.deepEqual(stepped(tree, ids, by), [])
})
test('knows whether the keys change an order, also at its end', () => {
  assert.deepEqual([['r1'], ['r1', 'r3'], ['c2']].map((ids) => inLine(tree, ids)), [true, true, true])
  assert.deepEqual([[], ['a'], ['r1', 'c1'], ['r1', 'a'], ['gone']].map((ids) => inLine(tree, ids)), [false, false, false, false, false])
})
test('a free layer of a row is moved, and the others step over it', () => {
  assert.deepEqual(nudged(tree, ['badge', 'm1'], right), [{ id: 'badge', props: { x: 6 } }])
  assert.deepEqual([['badge'], ['badge', 'm1'], ['m1', 'm2']].map((ids) => inLine(tree, ids)), [false, false, true])
  assert.deepEqual([stepped(tree, ['badge'], right), stepped(tree, ['m1'], left), stepped(tree, ['m2'], right)], [[], [], []])
  assert.deepEqual(stepped(tree, ['m1'], right).map(({ id, index }) => [id, index]), [['m1', 3]])
  assert.deepEqual(stepped(tree, ['m2'], left).map(({ id, index }) => [id, index]), [['m2', 1]], 'not under the photo')
})
