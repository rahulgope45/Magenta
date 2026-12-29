import assert from 'node:assert/strict'
import { test } from 'node:test'
import { around, type Box } from './drag.ts'
import type { Doc } from './generated/Doc.ts'
import type { Where } from './group.ts'
import { alike, anchor, factor, scaled, times } from './scale.ts'
import { grow, layoutAround, overlay, turn, type Tree } from './tree.ts'

const look = { opacity: 1, blur: 0, blend: 'normal', rotation: 0 }
const frame = { ...look, type: 'frame', strokeWidth: 0, radius: 0, layout: 'none', gap: 0, padding: 0, glass: 0, clip: false, align: 'start', justify: 'start', shadows: [], children: [] as string[] }
const own = { font: 'Inter', size: 16, weight: 400, lineHeight: 1.5, letterSpacing: 0.1, italic: false }
const text = { ...look, type: 'text', w: 'hug', h: 'hug', text: 'Hi', color: '$ink', textAlign: 'left', direction: 'across', accents: [] }
const shape = { ...look, type: 'shape', kind: 'rectangle', w: 10, h: 10, strokeWidth: 0, radius: 0, shadows: [] }
const design = (roots: string[], nodes: Record<string, object>): Tree => grow({
  version: 14, name: 'T', tokens: { gap: 8, ink: '#111111' }, textStyles: { title: { ...own, size: '$gap' } }, pages: [{ id: 'canvas', name: 'Page 1', roots }],
  nodes: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, { id, name: id, x: 0, y: 0, ...node }])),
} as unknown as Doc)
/** Where layers are, worked out from numbers alone. Those without are 40 by 20. */
const whereIn = (tree: Tree): Where => (id) => {
  const { node } = tree.branches.get(id)!, parent = tree.parents.get(id), number = (side: unknown, usual: number) => (typeof side === 'number' ? side : usual)
  const w = number(node.w, 40), h = number('h' in node ? node.h : 2, 20), home = parent ? whereIn(tree)(parent) : null, at = { x: node.x + w / 2, y: node.y + h / 2 }
  const middle = home ? around({ x: home.x + at.x, y: home.y + at.y }, { x: home.x + home.w / 2, y: home.y + home.h / 2 }, home.angle) : at
  return { x: middle.x - w / 2, y: middle.y - h / 2, w, h, angle: turn(tree, id) }
}
const run = (tree: Tree, ids: string[], by: number, at = { x: 0, y: 0 }) => Object.fromEntries(scaled(tree, ids, by, at, whereIn(tree)).map(({ id, props }) => [id, props]))

test('everything in a frame grows with it', () => {
  const tree = design(['card'], {
    card: { ...frame, x: 100, y: 50, w: 200, h: 'hug', strokeWidth: 1, radius: 12, layout: 'column', gap: '$gap', padding: 16, glass: 10, blur: 2, shadows: [{ x: 0, y: 4, blur: 8, spread: -1, color: '#000000' }], children: ['title', 'line'] },
    title: { ...text, ...own }, line: { ...look, type: 'line', w: 'fill', stroke: '#111111', strokeWidth: 2, start: 'none', end: 'arrow' },
  })
  assert.deepEqual(run(tree, ['card'], 2, { x: 100, y: 50 }), {
    card: { x: 100, y: 50, w: 400, strokeWidth: 2, radius: 24, gap: 16, padding: 32, glass: 20, blur: 4, shadows: [{ x: 0, y: 8, blur: 16, spread: -2, color: '#000000' }] },
    // Its place is for the column to decide, and it still fills it.
    title: { size: 32 }, line: { strokeWidth: 4 },
  })
})
test('grain grows as far as it can', () => {
  const tree = design(['a', 'b', 'c'], { a: { ...shape, grain: 0.2, grainSize: 3 }, b: { ...shape, grain: 0.2, grainSize: 15 }, c: { ...shape, grain: 0, grainSize: 1 } })
  assert.deepEqual(['a', 'b', 'c'].map((id) => run(tree, ['a', 'b', 'c'], 2)[id]!.grainSize), [6, 20, undefined])
  assert.equal(run(tree, ['a'], 0.1).a!.grainSize, 0.5)
})
test('padding grows on each side', () => {
  const tree = design(['a', 'b', 'c'], { a: { ...frame, w: 10, h: 10, padding: [8, '$gap'] }, b: { ...frame, w: 10, h: 10, padding: { top: 1, right: 0, bottom: 2, left: '$gap' } }, c: { ...frame, w: 10, h: 10, padding: [0, 0] } })
  const { a, b, c } = run(tree, ['a', 'b', 'c'], 2)
  assert.deepEqual([a!.padding, b!.padding, c!.padding], [[16, 16], { top: 2, right: 0, bottom: 4, left: 16 }, undefined])
})
test('a size from a token or a text style becomes a number, and colors keep their token', () => {
  const tree = design(['a', 'b'], { a: { ...text, style: 'title' }, b: { ...text, ...own, size: '$gap' } }), { a, b } = run(tree, ['a', 'b'], 3)
  assert.deepEqual(a, { x: 0, y: 0, style: null, ...own, size: 24 })
  assert.deepEqual(b, { x: 0, y: 0, size: 24 })
})
test('the thickness of a drawn line grows with its box already', () => {
  const vector = { ...look, type: 'vector', stroke: '#111111', strokeWidth: 3, strokeCap: 'round', viewBox: [0, 0, 24, 12], path: 'M0 0h9', fillRule: 'nonzero' }
  const tree = design(['a', 'b'], { a: { ...vector, w: 48, h: 24 }, b: { ...vector, w: 'hug', h: 'hug' } }), { a, b } = run(tree, ['a', 'b'], 2)
  assert.deepEqual(a, { x: 0, y: 0, w: 96, h: 48 })
  assert.deepEqual([b!.w, b!.h], [48, 24], 'one as large as its drawing gets a size, or it would stay')
})
test('what is in a group or a free frame keeps its place in it', () => {
  const tree = design(['group'], { group: { ...look, type: 'group', x: 10, y: 10, w: 100, h: 50, children: ['dot', 'inner'] }, dot: { ...shape, x: 90, y: 40 }, inner: { ...frame, x: 5, y: 6, w: 40, h: 20, children: ['deep'] }, deep: { ...shape, x: 3, y: 4 } })
  assert.deepEqual(run(tree, ['group', 'dot'], 0.5, { x: 10, y: 10 }), {
    group: { x: 10, y: 10, w: 50, h: 25 }, dot: { x: 45, y: 20, w: 5, h: 5 }, inner: { x: 2.5, y: 3, w: 20, h: 10 }, deep: { x: 1.5, y: 2, w: 5, h: 5 },
  }, 'also when a layer in it is selected too')
})
test('the anchor stays where it is, also of turned layers in turned frames', () => {
  const tree = design(['page'], { page: { ...frame, x: 40, y: 30, w: 300, h: 200, rotation: 30, children: ['a', 'b'] }, a: { ...shape, x: 20, y: 30, w: 80, h: 40, rotation: 20 }, b: { ...shape, x: 150, y: 90, w: 50, h: 60 } })
  const where = whereIn(tree), at = anchor(where('a'), { x: 1, y: 1 }), after = overlay(tree, scaled(tree, ['a', 'b'], 1.5, at, where)), now = whereIn(after)
  const near = (one: { x: number; y: number }, other: { x: number; y: number }) => assert.ok(Math.hypot(one.x - other.x, one.y - other.y) < 0.02, `${JSON.stringify(one)} ${JSON.stringify(other)}`)
  near(anchor(now('a'), { x: 1, y: 1 }), at)
  // The other one is half as far away again.
  const [old, next] = [anchor(where('b'), null), anchor(now('b'), null)]
  near(next, { x: at.x + (old.x - at.x) * 1.5, y: at.y + (old.y - at.y) * 1.5 })
})
test('in a row a layer only gets a size, in numbers where it filled the row', () => {
  const tree = design(['row'], { row: { ...frame, w: 300, h: 100, layout: 'row', children: ['a'] }, a: { ...shape, w: 'fill', h: 30 } })
  assert.equal(layoutAround(tree, 'a'), 'row')
  assert.deepEqual(run(tree, ['a'], 2), { a: { w: 80, h: 60 } })
})
test('blur and glass stop where the format does, and 100% changes nothing', () => {
  const tree = design(['a'], { a: { ...frame, w: 10, h: 10, blur: 150, glass: 80 } }), { a } = run(tree, ['a'], 2)
  assert.deepEqual([a!.blur, a!.glass], [200, 100])
  assert.deepEqual(scaled(tree, ['a'], 1, { x: 0, y: 0 }, whereIn(tree)), [])
})
test('how far a handle was dragged decides the size', () => {
  const box: Box = { x: 0, y: 0, w: 200, h: 100 }
  assert.equal(factor(box, { x: 1, y: 0 }, { x: 100, y: 999 }), 1.5, 'a side goes by its own direction')
  assert.equal(factor(box, { x: 0, y: -1 }, { x: 0, y: -100 }), 2)
  assert.equal(factor(box, { x: 1, y: 1 }, { x: 200, y: 100 }), 2)
  assert.equal(factor(box, { x: -1, y: -1 }, { x: 100, y: 50 }), 0.5)
  assert.equal(factor(box, { x: 1, y: 0 }, { x: 50, y: 0 }, true), 1.5, 'around the middle it goes twice as fast')
  assert.equal(factor(box, { x: 1, y: 0 }, { x: 0.3, y: 0 }), 1, 'to a whole pixel')
  assert.equal(factor(box, { x: 1, y: 0 }, { x: -900, y: 0 }), 0.01, 'never away')
})
test('a layer without a size stays as it is', () => {
  assert.equal(factor({ w: 0, h: 0 }, { x: 1, y: 1 }, { x: 50, y: 50 }), 1)
  assert.equal(factor({ w: 0, h: 80 }, { x: 1, y: 0 }, { x: 50, y: 0 }), 1)
  assert.equal(factor({ w: 0, h: 80 }, { x: 1, y: 1 }, { x: 50, y: 40 }), 1.5, 'the other side can still grow')
})
test('a thin layer grows pixel by pixel too', () => {
  const tall = { w: 10, h: 1000 }, line = { w: 1, h: 800 }
  assert.deepEqual([1, 40, 60].map((y) => Math.round(factor(tall, { x: 1, y: 1 }, { x: 0, y }) * 1000)), [1001, 1040, 1060])
  assert.equal(factor(line, { x: 1, y: 1 }, { x: 0, y: -500 }), 0.375)
  assert.equal(factor({ w: 800, h: 1 }, { x: 0, y: 1 }, { x: 0, y: 0.5 }), 1.5)
})
test('scaling goes on while an agent changes something else, and not when it would come out differently', () => {
  const nodes = { page: { ...frame, w: 300, h: 200, children: ['a'] }, other: { ...frame, x: 400, w: 300, h: 200 }, a: { ...frame, x: 20, y: 30, w: 80, h: 40, radius: '$gap', shadows: [{ x: 0, y: 4, blur: 8, spread: 0, color: '#000000' }], children: ['b'] }, b: { ...text, ...own } }
  const tree = design(['page', 'other'], nodes), where = whereIn(tree), same = (more: object) => alike(tree, design(['page', 'other'], { ...nodes, ...more }), ['a'], where)
  assert.ok(same({}))
  assert.ok(same({ a: { ...nodes.a, fill: '#ff0000', name: 'Card' }, other: { ...nodes.other, x: 900 } }), 'what scaling leaves alone')
  assert.ok(same({ a: { ...nodes.a, shadows: [{ color: '#000000', spread: 0, blur: 8, y: 4, x: 0 }] } }), 'the same in another order')
  assert.ok(!same({ page: { ...nodes.page, children: [] }, other: { ...nodes.other, children: ['a'] } }), 'in another frame, at the same place there')
  assert.ok(!same({ page: { ...nodes.page, layout: 'row' } }))
  assert.ok(!same({ a: { ...nodes.a, x: 25 } }))
  assert.ok(!same({ b: { ...nodes.b, style: 'title' } }), 'its size comes from a style now')
  assert.ok(!same({ b: { ...nodes.b, text: 'Much longer' } }), 'it has another width now')
  assert.ok(!same({ a: { ...nodes.a, children: [] } }))
  assert.ok(!alike(tree, design(['other'], { other: nodes.other }), ['a'], where), 'deleted')
  const wider = { ...tree, tokens: { ...tree.tokens, gap: 12 } }
  assert.ok(!alike(tree, wider, ['a'], where), 'a token that it uses')
})
test('another grain size is noticed, also where both stop at the smallest', () => {
  const tree = (grainSize: number, grain = 0.2) => design(['a'], { a: { ...shape, grain, grainSize } }), where = whereIn(tree(1)), same = (one: Tree, other: Tree) => alike(one, other, ['a'], where)
  assert.ok(same(tree(1), tree(1)))
  assert.ok(!same(tree(1), tree(0.5)))
  assert.ok(!same(tree(20), tree(19)))
  assert.ok(same(tree(1, 0), tree(0.5, 0)), 'without grain')
})
test('scaling goes on when the one before it is saved, also for a text that had a style', () => {
  const tree = design(['a'], { a: { ...text, style: 'title' } }), where = whereIn(tree), [first] = scaled(tree, ['a'], 2, { x: 0, y: 0 }, where)
  // Null takes the style away, so the saved text has none.
  const { style, ...letters } = first!.props
  assert.equal(style, null)
  const saved = design(['a'], { a: { ...text, ...letters } })
  assert.ok(alike(overlay(tree, first!), saved, ['a'], where))
  assert.ok(!alike(overlay(tree, first!), design(['a'], { a: { ...text, ...letters, size: 99 } }), ['a'], where), 'a change of someone else')
})
test('the anchor is across from the handle, or in the middle', () => {
  assert.deepEqual(anchor({ x: 10, y: 20, w: 100, h: 40, angle: 0 }, { x: 1, y: 0 }), { x: 10, y: 40 })
  assert.deepEqual(anchor({ x: 10, y: 20, w: 100, h: 40, angle: 90 }, null), { x: 60, y: 40 })
})
test('a typed size', () => {
  assert.deepEqual(['2', '50%', ' 1.5x ', '0,5', '200 %'].map(times), [2, 0.5, 1.5, 0.5, 2])
  for (const wrong of ['', 'big', '0', '-2', '1000', '0.1%', '2 3']) assert.match(String(times(wrong)), /such as 2 or 50%/, wrong)
})
test('scaled from its corner, a layer keeps the tokens of its place', () => {
  const node = { id: 'a', name: 'a', type: 'shape', kind: 'rectangle', x: '$m', y: '$m', w: 100, h: 50, rotation: 0, blur: 0, radius: 0, strokeWidth: 0, shadows: [] }
  const tree = grow({ version: 14, name: 'T', tokens: { m: 48 }, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['a'] }], nodes: { a: node } } as unknown as Doc), where = () => ({ x: 48, y: 48, w: 100, h: 50, angle: 0 })
  const props = (at: { x: number; y: number }) => scaled(tree, ['a'], 2, at, where)[0]!.props
  assert.deepEqual(props({ x: 48, y: 48 }), { w: 200, h: 100 })
  assert.deepEqual(props({ x: 48, y: 98 }), { y: -2, w: 200, h: 100 })
})
