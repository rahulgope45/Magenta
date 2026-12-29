import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dropped, holder, taker, under } from './drop.ts'
import type { Doc } from './generated/Doc.ts'
import type { Op } from './generated/Op.ts'
import type { Where } from './group.ts'
import { applied, grow, inOrder } from './tree.ts'

const EVERY = { x: 0, y: 0, w: 10, h: 10, rotation: 0, opacity: 1 }
const node = (id: string, more: object = {}) => ({ ...EVERY, id, name: id, type: 'shape', kind: 'rectangle', ...more })
const frame = (id: string, children: string[], more: object = {}) => node(id, { type: 'frame', layout: 'none', w: 100, h: 200, children, ...more })
const doc = (roots: string[], ...nodes: { id: string }[]) => ({ version: 13, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots }], nodes: Object.fromEntries(nodes.map((one) => [one.id, one])) }) as unknown as Doc
/** Two pages, with a group and a row in them. */
const tree = grow(doc(['one', 'two', 'loose'],
  frame('one', ['a', 'g', 'b'], { x: 0 }), node('a', { x: 5, y: 6 }), node('b', { x: 50, y: 60, w: 'fill' }),
  { ...node('g', { type: 'group', x: 20, y: 20, w: 30, h: 10 }), children: ['g1', 'g2'] } as { id: string }, node('g1'), node('g2', { x: 20 }),
  frame('two', ['row', 'c'], { x: 200 }), frame('row', ['r1', 'r2'], { layout: 'row', x: 10, y: 100, w: 80, h: 20 }), node('r1'), node('r2', { x: 10 }), node('c'),
  node('loose', { x: 400 })))
/** As if nothing was turned. */
const where: Where = (id) => {
  const { node } = tree.branches.get(id)!, parent = tree.parents.get(id), at = parent ? where(parent) : { x: 0, y: 0 }
  return { x: at.x + node.x, y: at.y + node.y, w: typeof node.w === 'number' ? node.w : 100, h: Number((node as { h: unknown }).h), angle: 0 }
}
const none = { x: 0, y: 0 }

test('a layer belongs to the frame around its groups', () => {
  assert.deepEqual(['a', 'g1', 'r1', 'loose', 'one'].map((id) => under(tree, id)), ['one', 'one', 'row', null, null])
})
test('the frame under the pointer takes a layer, if it is larger', () => {
  const size = (id: string) => { const { w, h } = where(id); return w * h }
  assert.equal(taker(tree, 'c', ['a'], 'one', size), 'two')
  assert.equal(taker(tree, 'r1', ['a'], 'one', size), 'row')
  assert.equal(taker(tree, null, ['a'], 'one', size), null)
  // On a group, the frame around it is meant.
  assert.equal(taker(tree, 'g1', ['c'], 'two', size), 'one')
  // A page is not swallowed by one next to it that is as large, and a card not by a button in it.
  assert.equal(taker(tree, 'two', ['one'], null, size), null)
  assert.equal(taker(tree, 'r1', ['b'], 'one', (id) => (id === 'b' ? 5000 : size(id))), 'two')
  // The frame that it is in keeps it, however large it is.
  assert.equal(taker(tree, 'a', ['b'], 'one', (id) => (id === 'b' ? 1e9 : size(id))), 'one')
})
test('what is dragged goes in the order in which it is painted', () => {
  assert.deepEqual(inOrder(tree, ['c', 'b', 'a']), ['a', 'b', 'c'])
})
test('a layer goes into another frame on top of what is there, and stays where it is on the canvas', () => {
  const ops = dropped(tree, ['a'], { parent: 'two' }, { x: 230, y: 40 }, where)
  assert.deepEqual(ops, [{ op: 'move', id: 'a', parent: 'two', index: 2 }, { op: 'update', id: 'a', props: { x: 35, y: 46, rotation: 0 } }])
  assert.deepEqual(applied(tree, ops).branches.get('two')!.children.map((child) => child.node.id), ['row', 'c', 'a'])
})
test('out of every frame, it belongs to the canvas', () => {
  const [move, update] = dropped(tree, ['c'], { parent: null }, { x: -300, y: 0.4 }, where)
  assert.deepEqual([move, (update as { props: unknown }).props], [{ op: 'move', id: 'c', parent: null, index: 3 }, { x: -100, y: 0, rotation: 0 }])
})
test('what a layer filled becomes a number', () => {
  const [, update] = dropped(tree, ['b'], { parent: null }, none, where)
  assert.equal((update as unknown as { props: { w: unknown } }).props.w, 100)
})
test('several layers go together, and nothing shifts between them', () => {
  const ops = dropped(tree, ['b', 'a'], { parent: 'two' }, { x: 200.4, y: 0 }, where), props = ops.flatMap((op) => (op.op === 'update' ? [[op.id, op.props.x, op.props.y]] : []))
  assert.deepEqual(props, [['a', 5, 6], ['b', 50, 60]])
  assert.deepEqual(ops.filter((op) => op.op === 'move').map((op) => (op as { index: number }).index), [2, 3])
})
test('in a row, layers go next to each other at the place that is shown', () => {
  const ops = dropped(tree, ['a', 'g', 'r1'], { parent: 'row', index: 1 }, none, where)
  assert.deepEqual(applied(tree, ops).branches.get('row')!.children.map((child) => child.node.id), ['r2', 'a', 'g', 'r1'])
  // The row decides where they are.
  assert.ok(ops.every((op) => op.op !== 'update' || !('x' in op.props)))
  const first = applied(tree, dropped(tree, ['a'], { parent: 'row', index: 0 }, none, where))
  assert.deepEqual(first.branches.get('row')!.children.map((child) => child.node.id), ['a', 'r1', 'r2'])
})
test('a layer that leaves a group leaves the others in it', () => {
  const after = applied(tree, dropped(tree, ['g1'], { parent: 'two' }, none, where)), both = applied(tree, dropped(tree, ['g1', 'g2'], { parent: 'two' }, none, where))
  assert.deepEqual([after.branches.get('g')!.children.map((child) => child.node.id), after.parents.get('g1')], [['g2'], 'two'])
  // The last one takes the group away.
  assert.equal(both.branches.has('g'), false)
})
test('on another page a layer keeps its place on the canvas', () => {
  const ops: Op[] = dropped(tree, ['g1', 'loose'], { parent: 'page-2', page: true }, none, where)
  assert.deepEqual(ops, [
    { op: 'move', id: 'g1', parent: 'page-2' }, { op: 'update', id: 'g1', props: { x: 20, y: 20, rotation: 0 } },
    { op: 'move', id: 'loose', parent: 'page-2' }, { op: 'update', id: 'loose', props: { x: 400, y: 0, rotation: 0 } },
  ])
})
test('a free layer is dropped at a place of its own, also next to others that go into the row', () => {
  const free = grow(doc(['one', 'row'], frame('one', ['a', 'b']), node('a', { x: 5, y: 6, free: true }), node('b', { x: 50 }), frame('row', ['r1'], { layout: 'row', x: 200 }), node('r1')))
  const at: Where = (id) => { const { x, y } = free.branches.get(id)!.node as unknown as Record<string, number>, parent = free.parents.get(id), home = parent ? at(parent) : { x: 0, y: 0 }; return { x: home.x + x!, y: home.y + y!, w: 10, h: 10, angle: 0 } }
  const props = (ops: Op[]) => Object.fromEntries(ops.flatMap((op) => (op.op === 'update' ? [[op.id, op.props]] : [])))
  assert.deepEqual(props(dropped(free, ['a'], { parent: 'row' }, { x: 200, y: 0 }, at)), { a: { x: 5, y: 6, rotation: 0 } })
  assert.deepEqual(props(dropped(free, ['a', 'b'], { parent: 'row', index: 1 }, { x: 200, y: 0 }, at)), { a: { x: 5, y: 6, rotation: 0 }, b: { rotation: 0 } })
})
test('what is dropped on a background goes into the frame that has it', () => {
  const photo = (more: object = {}, children: string[] = []) => grow(doc(['hero'], frame('hero', ['photo', 'title'], { layout: 'column' }), frame('photo', children, { w: 'fill', h: 'fill', free: true, ...more }), node('title'), ...children.map((id) => node(id))))
  const on = (tree: ReturnType<typeof photo>) => taker(tree, 'photo', ['title'], 'hero', (id) => (id === 'title' ? 1 : 100))
  assert.equal(on(photo()), 'hero')
  assert.equal(on(photo({ w: 50 })), 'photo', 'a card that is smaller')
  assert.equal(on(photo({ free: false })), 'photo', 'one that shares the room with others')
  assert.equal(on(photo({}, ['in'])), 'photo', 'one that holds something already')
})
test('what is drawn on a background goes into the frame that has it', () => {
  const photo = (id: string) => frame(id, [], { w: 'fill', h: 'fill', free: true })
  const tree = grow(doc(['hero', 'page'], frame('hero', ['photo', 'title', 'card'], { layout: 'column' }), photo('photo'), node('title'), frame('card', []), frame('page', [])))
  assert.deepEqual(['photo', 'title', 'card', 'hero', 'page', null].map((id) => holder(tree, id)), ['hero', 'hero', 'card', 'hero', 'page', null])
})
test('an empty frame with only grain takes nothing, whatever its size and place', () => {
  const veil = { w: 1440, h: 4000, x: 3, grain: 0.15, glass: 0, shadows: [] }
  const on = (more: object) => grow(doc(['page', 'top'], frame('page', ['card', 'veil']), node('card'), frame('veil', [], { ...veil, ...more }), frame('top', [], { ...veil, ...more })))
  const goes = (tree: ReturnType<typeof on>) => ['veil', 'top'].flatMap((id) => [holder(tree, id), taker(tree, id, ['card'], 'page', (id) => (id === 'card' ? 1 : 100))])
  assert.deepEqual(goes(on({})), ['page', 'page', null, null])
  assert.deepEqual(goes(on({ grain: 0 })), ['veil', 'veil', 'top', 'top'], 'an empty box')
})
test('a frame that is as large as the one around it, but not in the same place, is no background', () => {
  for (const more of [{ x: 200 }, { y: -5 }, { rotation: 10 }]) {
    const tree = grow(doc(['page'], frame('page', ['panel', 'a']), frame('panel', [], { w: 'fill', h: 'fill', ...more }), node('a')))
    assert.deepEqual([holder(tree, 'panel'), taker(tree, 'panel', ['a'], 'page', (id) => (id === 'a' ? 1 : 100))], ['panel', 'panel'], JSON.stringify(more))
  }
})
test('a layer that is dropped keeps the token of a side that comes out the same', () => {
  const tree = grow({ ...doc(['one', 'two'], frame('one', ['a']), node('a', { x: '$m', y: '$m' }), frame('two', [], { x: 200 })), tokens: { m: 20 } } as unknown as Doc)
  const at: Where = (id) => { const { x, y } = tree.branches.get(id)!.node, parent = tree.parents.get(id), home = parent ? at(parent) : { x: 0, y: 0 }; return { x: home.x + x, y: home.y + y, w: 10, h: 10, angle: 0 } }
  const [, update] = dropped(tree, ['a'], { parent: 'two' }, { x: 230, y: 0 }, at)
  assert.deepEqual((update as { props: unknown }).props, { x: 50, rotation: 0 })
})
