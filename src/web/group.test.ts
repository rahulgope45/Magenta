import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import type { Box } from './drag.ts'
import { around as turned } from './drag.ts'
import type { Op } from './generated/Op.ts'
import { affects, bounds, fitted, grouped, meant, reach, sameLayers, snug, stretched, unbound, ungrouped, type Where } from './group.ts'
import { applied, grow, type Tree } from './tree.ts'
import type { Node } from './node.ts'

const node = (id: string, type: string, children?: string[]) => ({ id, name: id, type, ...(children && { children }) })
/** A page with a text, and a group that holds a box, a card with a label, and a group with a dot. */
const tree = grow({
  version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['page'] }],
  nodes: {
    page: node('page', 'frame', ['title', 'outer']), title: node('title', 'text'), outer: node('outer', 'group', ['box', 'card', 'inner']),
    box: node('box', 'shape'), card: node('card', 'frame', ['label']), label: node('label', 'text'), inner: node('inner', 'group', ['dot']), dot: node('dot', 'shape'),
  },
} as unknown as Doc)

test('a click on something in a group means the outermost group', () => {
  assert.deepEqual(['title', 'box', 'label', 'dot', 'page'].map((id) => meant(tree, id, [])), ['title', 'outer', 'outer', 'outer', 'page'])
  assert.equal(meant(tree, 'dot', ['outer']), 'outer')
  assert.equal(meant(tree, null, ['outer']), null)
})
test('next to a layer that was reached in a group, a click means the others in it', () => {
  assert.deepEqual(['box', 'label', 'dot'].map((id) => meant(tree, id, ['box'])), ['box', 'label', 'inner'])
  assert.equal(meant(tree, 'dot', ['dot']), 'dot')
  assert.equal(meant(tree, 'dot', ['title']), 'outer')
})
test('a group stays open for as long as one of its layers is selected, also when others are added', () => {
  assert.deepEqual(['box', 'label', 'dot'].map((id) => meant(tree, id, ['box', 'title'])), ['box', 'label', 'inner'])
})
test('a double-click goes one level in', () => {
  assert.deepEqual(['box', 'label', 'dot'].map((id) => meant(tree, id, ['outer'], true)), ['box', 'label', 'inner'])
  assert.equal(meant(tree, 'dot', ['inner'], true), 'dot')
})

const close = (box: object | null, wanted: object) => assert.deepEqual(Object.fromEntries(Object.entries(box!).map(([key, n]) => [key, Math.round(n * 1000) / 1000 + 0])), wanted)
test('the box of a group is around all that is in it, also when that is turned', () => {
  const at = (x: number, y: number, w: number, h: number, rotation = 0) => ({ x, y, w, h, rotation, middle: { x: x + w / 2, y: y + h / 2 } })
  close(bounds([at(10, 20, 30, 40), at(-5, 30, 10, 100)]), { x: -5, y: 20, w: 45, h: 110 })
  close(bounds([at(0, 0, 100, 20, 90)]), { x: 40, y: -40, w: 20, h: 100 })
  // A group that is in it can have a box that is off, and turns around the middle of that one.
  close(bounds([{ ...at(0, 0, 10, 10, 180), middle: { x: 10, y: 10 } }]), { x: 10, y: 10, w: 10, h: 10 })
  assert.equal(bounds([]), null)
})
test('a group reaches to the far edge of what is in it, from the place that operations give it', () => {
  const at = (x: number, y: number, w: number, h: number, rotation = 0) => ({ x, y, w, h, rotation, middle: { x: x + w / 2, y: y + h / 2 } })
  close(reach([at(0, 0, 240, 34)]), { w: 240, h: 34 })
  close(reach([at(30, -10, 100, 20), at(0, 0, 50, 5)]), { w: 130, h: 10 })
  close(reach([at(0, 0, 100, 20, 90)]), { w: 60, h: 60 })
  close(reach([at(-50, -50, 20, 20)]), { w: 0, h: 0 })
  assert.equal(reach([]), null)
})

const box = (id: string, type: string, [x, y, w, h]: number[], more: object = {}) => ({ id, name: id, type, x, y, w, h, opacity: 1, rotation: 0, ...more })
/** A page with a turned card and two boxes, a row, and a group in a turned group. */
const page = (more: Record<string, object> = {}) => grow({
  version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['page', 'loose'] }],
  nodes: Object.fromEntries(Object.entries({
    page: box('page', 'frame', [100, 50, 600, 400], { layout: 'none', children: ['a', 'card', 'b', 'outer'] }),
    a: box('a', 'shape', [10, 20, 100, 40]), b: box('b', 'shape', [200, 60, 50, 50], { rotation: 30 }),
    card: box('card', 'frame', [300, 100, 120, 80], { layout: 'none', rotation: 90, children: ['c'] }), c: box('c', 'shape', [10, 10, 30, 20]),
    outer: box('outer', 'group', [50, 200, 100, 60], { rotation: 45, opacity: 0.5, children: ['d', 'inner'] }), d: box('d', 'shape', [0, 0, 40, 20]),
    inner: box('inner', 'group', [60, 20, 40, 40], { children: ['e'] }), e: box('e', 'shape', [0, 0, 40, 40]),
    loose: box('loose', 'shape', [0, 600, 10, 10]),
  }).map(([id, node]) => [id, { ...node, ...more[id] }])),
} as unknown as Doc)
/** What the window measures: where a layer is on the canvas before it is turned, and how far it is turned in all. */
const seen = (tree: Tree): Where => (id) => {
  const { x, y, w, h, rotation } = tree.branches.get(id)!.node as unknown as Box & { rotation: number }, parent = tree.parents.get(id)
  if (!parent) return { x, y, w, h, angle: rotation }
  const home = seen(tree)(parent), at = turned({ x: home.x + x + w / 2, y: home.y + y + h / 2 }, { x: home.x + home.w / 2, y: home.y + home.h / 2 }, home.angle)
  return { x: at.x - w / 2, y: at.y - h / 2, w, h, angle: home.angle + rotation }
}
/** Checks that nothing moved, except for the box of a group. */
const still = (before: Tree, ops: Op[], ids: string[]): Tree => {
  const after = applied(before, ops)
  for (const id of ids) {
    const [old, now] = [seen(before)(id), seen(after)(id)]
    for (const key of ['x', 'y', 'w', 'h', 'angle'] as const) assert.ok(Math.abs(old[key] - now[key]) < 0.03, `${id} ${key}: ${old[key]} is now ${now[key]}`)
  }
  return after
}
const kids = (tree: Tree, id: string) => tree.branches.get(id)!.children.map(({ node }) => node.id)

test('a group takes the place of the front one, and fits what is in it', () => {
  const tree = page(), ops = grouped(tree, ['b', 'a'], 'group', seen(tree)), after = still(tree, ops, ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual([kids(after, 'page'), kids(after, 'group')], [['card', 'group', 'outer'], ['a', 'b']])
  const { x, y, w, h, name } = after.branches.get('group')!.node as unknown as Box & { name: string }
  assert.deepEqual({ x, y, w, h, name }, { x: 10, y: 20, w: 249.15, h: 99.15, name: 'Group' })
})
test('layers from other frames come into the frame of the front one, and stay where they are', () => {
  const tree = page()
  const card = still(tree, grouped(tree, ['a', 'c'], 'group', seen(tree)), ['a', 'c'])
  assert.equal(card.parents.get('group'), 'card')
  const top = still(tree, grouped(tree, ['c', 'loose'], 'group', seen(tree)), ['c', 'loose'])
  assert.deepEqual([top.roots.map(({ node }) => node.id), kids(top, 'group')], [['page', 'group'], ['c', 'loose']])
})
test('a layer that filled its frame keeps the size it had', () => {
  const tree = page({ a: { w: 'fill' } }), where = seen(page())
  const after = applied(tree, grouped(tree, ['a', 'b'], 'group', where)).branches.get('a')!.node as unknown as Box
  assert.deepEqual([after.w, after.h], [100, 40])
})
test('taking a group apart leaves everything where it is, in the same order', () => {
  const tree = page(), { ops, ids } = ungrouped(tree, ['outer', 'a'], seen(tree)), after = still(tree, ops, ['a', 'b', 'd', 'e', 'inner'])
  assert.deepEqual([ids, kids(after, 'page')], [['d', 'inner', 'a'], ['a', 'card', 'b', 'd', 'inner']])
  assert.equal(after.branches.has('outer'), false)
  assert.equal(after.branches.get('d')!.node.opacity, 0.5)
  const inside = ungrouped(tree, ['inner'], seen(tree))
  assert.deepEqual(kids(still(tree, inside.ops, ['e', 'd']), 'outer'), ['d', 'e'])
  assert.deepEqual(ungrouped(tree, ['a'], seen(tree)), { ops: [], ids: ['a'] })
})
test('a group is made to fit after a change in it, and so are the groups around it', () => {
  const tree = page(), move: Op[] = [{ op: 'update', id: 'e', props: { x: 30, y: -50 } }]
  const ops = fitted(tree, move, seen(tree)), drawn = applied(tree, move), after = still(drawn, ops.slice(1), ['d', 'e', 'a'])
  assert.deepEqual(ops[0], move[0])
  for (const id of ['inner', 'outer']) {
    const parts = after.branches.get(id)!.children.map(({ node }) => node as unknown as Box), { w, h } = after.branches.get(id)!.node as unknown as Box
    const [x, y] = [Math.min(...parts.map((p) => p.x)), Math.min(...parts.map((p) => p.y))]
    assert.ok(Math.hypot(x, y, Math.max(...parts.map((p) => p.x + p.w)) - w, Math.max(...parts.map((p) => p.y + p.h)) - h) < 0.05, id)
  }
  assert.deepEqual(fitted(drawn, ops.slice(1), seen(tree)).length, ops.length - 1, 'it fits, so there is nothing more to do')
})
test('a group fits after something in it was deleted, and a change elsewhere is left alone', () => {
  const tree = page(), gone = applied(tree, fitted(tree, [{ op: 'delete', id: 'inner' }], seen(tree)))
  const { w, h } = gone.branches.get('outer')!.node as unknown as Box
  assert.deepEqual([w, h], [40, 20])
  const last: Op[] = [{ op: 'delete', id: 'e' }], all: Op[] = [{ op: 'delete', id: 'd' }, { op: 'delete', id: 'inner' }], move: Op[] = [{ op: 'update', id: 'a', props: { x: 0 } }]
  assert.ok(!fitted(tree, last, seen(tree)).some((op) => op.op === 'update' && op.id === 'inner'))
  assert.deepEqual([fitted(tree, all, seen(tree)), fitted(tree, move, seen(tree))], [all, move])
})
/** What becomes of the layers in a group of 100 by 50 that is made twice as wide. */
const wider = (nodes: Record<string, object>) => {
  const tree = grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['g'] }], nodes: { g: box('g', 'group', [5, 5, 100, 50], { children: Object.keys(nodes).filter((id) => id !== 'deep') }), ...nodes } } as unknown as Doc)
  const where: Where = (id) => { const all = seen(tree)(id); return { ...all, w: Number(all.w) || 30, h: Number(all.h) || 10 } }
  return Object.fromEntries(stretched(tree, 'g', { w: 200 }, where).map(({ id, props }) => [id, props]))
}
test('a group that is made larger stretches what is in it', () => {
  assert.deepEqual(wider({ a: box('a', 'shape', [10, 20, 40, 30]) }), { g: { w: 200 }, a: { x: 20, y: 20, w: 80, h: 30 } })
})
test('letters keep their size, and stay in the middle of where they were', () => {
  const text = { ...box('t', 'text', [35, 20, 0, 0]), w: 'hug', h: 'hug' }, block = { ...box('u', 'text', [10, 20, 40, 0]), h: 'hug' }
  const { t, u } = wider({ t: text, u: block })
  assert.deepEqual([t, u], [{ x: 85, y: 20 }, { x: 20, y: 20, w: 80 }])
})
test('turned layers get longer along the side that is stretched, and a line keeps its ends in place', () => {
  const { up, line } = wider({ up: box('up', 'shape', [10, 10, 40, 20], { rotation: 90 }), line: { ...box('line', 'line', [0, 0, 100, 0], { rotation: 45 }), h: undefined } })
  assert.deepEqual(up, { x: 40, y: 0, w: 40, h: 40 })
  const { w, rotation } = line as { w: number; rotation: number }
  assert.deepEqual([w, rotation], [158.11, 26.57])
})
test('a group in a group is stretched with what is in it', () => {
  const { inner, deep } = wider({ inner: box('inner', 'group', [50, 0, 50, 50], { children: ['deep'] }), deep: box('deep', 'shape', [10, 10, 20, 20]) })
  assert.deepEqual([inner, deep], [{ x: 100, y: 0, w: 100, h: 50 }, { x: 20, y: 10, w: 40, h: 20 }])
})

test('a group with a box that is off fits before it is stretched, and nothing else moves', () => {
  const tree = grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['g'] }], nodes: { g: box('g', 'group', [100, 0, 100, 40], { children: ['s', 'in'] }), s: box('s', 'shape', [30, 0, 70, 40]), in: box('in', 'group', [30, 0, 5, 5], { children: ['t'] }), t: box('t', 'shape', [10, 0, 20, 40]) } } as unknown as Doc)
  const base = snug(tree, 'g', seen(tree)), of = (all: Tree, id: string) => { const { x, y, w, h } = all.branches.get(id)!.node as unknown as Box; return { x, y, w, h } }
  assert.deepEqual(['g', 's', 'in', 't'].map((id) => of(base, id)), [{ x: 130, y: 0, w: 70, h: 40 }, { x: 0, y: 0, w: 70, h: 40 }, { x: 10, y: 0, w: 20, h: 40 }, { x: 0, y: 0, w: 20, h: 40 }])
  const wide = stretched(base, 'g', { ...of(base, 'g'), w: 140 }, seen(tree)), after = applied(tree, wide.map(({ id, props }) => ({ op: 'update', id, props })))
  assert.deepEqual(['g', 's', 'in', 't'].map((id) => { const { x, w } = seen(after)(id); return [x, w] }), [[130, 140], [130, 140], [150, 40], [150, 40]])
  assert.equal(snug(base, 'g', seen(base)), base)
})
test('fitting one group leaves the group around it as it was, because its place would change with it', () => {
  const tree = page({ inner: { x: 90 } }), base = snug(tree, 'inner', seen(tree))
  assert.deepEqual(base.branches.get('outer')!.node, { ...tree.branches.get('outer')!.node })
})
test('a layer that fills its group stays at its edge when the group is stretched', () => {
  assert.deepEqual(wider({ a: { ...box('a', 'shape', [0, 0, 0, 20]), w: 'fill' } }), { g: { w: 200 }, a: { x: 0, y: 0, h: 20 } })
})
test('a group that goes away with its last layer takes no room in the group around it', () => {
  const tree = page(), after = applied(tree, fitted(tree, [{ op: 'delete', id: 'e' }], seen(tree)))
  assert.deepEqual([kids(after, 'outer'), after.branches.has('inner')], [['d'], false])
  const { w, h } = after.branches.get('outer')!.node as unknown as Box
  assert.deepEqual([w, h], [40, 20])
})
test('a group is made where its layers are seen, also when the last change is not saved yet', () => {
  const tree = page(), where = seen(applied(tree, [{ op: 'update', id: 'a', props: { x: 50 } }]))
  const update = grouped(tree, ['a'], 'group', where).find((op) => op.op === 'update' && op.id === 'a')
  assert.deepEqual(update, { op: 'update', id: 'a', props: { x: 0, y: 0, rotation: 0 } })
})
test('knows when other layers are in a group than before', () => {
  const tree = page(), same = (ops: Op[]) => sameLayers(tree, applied(tree, ops), 'outer')
  assert.equal(same([{ op: 'update', id: 'e', props: { x: 1 } }, { op: 'delete', id: 'a' }]), true)
  assert.deepEqual([same([{ op: 'delete', id: 'e' }]), same([{ op: 'move', id: 'd', parent: 'page' }]), same([{ op: 'move', id: 'a', parent: 'inner' }])], [false, false, false])
})
test('clearing a position counts as the default that Rust gives it', () => {
  const tree = grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['g'] }], nodes: { g: box('g', 'group', [0, 0, 150, 20], { children: ['a', 'b'] }), a: box('a', 'shape', [0, 0, 50, 20]), b: box('b', 'shape', [100, 0, 50, 20]) } } as unknown as Doc)
  const after = applied(tree, fitted(tree, [{ op: 'update', id: 'b', props: { x: null } }], seen(tree))), { w } = after.branches.get('g')!.node, { x } = after.branches.get('b')!.node
  assert.deepEqual([w, x], [50, 0])
})
test('nothing fills a group that is fitted, because each would grow with the other', () => {
  const tree = grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['g'] }], nodes: { g: box('g', 'group', [0, 0, 100, 20], { children: ['a', 'b'] }), a: box('a', 'shape', [0, 0, 100, 20]), b: box('b', 'shape', [20, 0, 50, 20]) } } as unknown as Doc)
  // As the window draws it: as wide as the group.
  const where: Where = (id) => ({ ...seen(tree)(id), ...(id === 'b' && { w: 100 }) }), sizes = (all: Tree) => ['g', 'b'].map((id) => all.branches.get(id)!.node.w)
  const once = applied(tree, fitted(tree, [{ op: 'update', id: 'b', props: { w: 'fill' } }], where))
  assert.deepEqual(sizes(once), [120, 100])
  assert.deepEqual(sizes(applied(once, fitted(once, [{ op: 'update', id: 'a', props: { name: 'A' } }], where))), [120, 100])
  // Also when the box of the group is right already.
  const held = page({ a: { w: 'fill' } }), inside = applied(held, [{ op: 'move', id: 'a', parent: 'inner', index: 0 }, { op: 'update', id: 'a', props: { x: 0, y: 0 } }])
  assert.equal(typeof snug(inside, 'inner', (id) => ({ ...seen(held)(id), ...(id === 'a' && { w: 40, h: 40 }) })).branches.get('a')!.node.w, 'number')
})
test('knows which changes are in a group, also a new layer in a card in it', () => {
  const node = { ...page().branches.get('a')!.node, id: 'new' }, tree = applied(page(), [{ op: 'create', parent: 'inner', node: box('row', 'frame', [0, 0, 40, 10], { children: [] }) as unknown as Node }])
  assert.deepEqual([{ op: 'create', node, parent: 'row' }, { op: 'create', node, parent: 'card' }, { op: 'move', id: 'a', parent: 'row' }, { op: 'delete', id: 'e' }, { op: 'delete', id: 'c' }].map((op) => affects(tree, [op as Op])), [true, false, true, true, false])
})
test('a group with a box that is off fits before it is turned, so that it turns around the middle that is seen', () => {
  const tree = grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['g'] }], nodes: { g: box('g', 'group', [0, 0, 100, 20], { children: ['a'] }), a: box('a', 'shape', [0, 0, 300, 20]) } } as unknown as Doc)
  const base = snug(tree, 'g', seen(tree)), { x, y, w, h } = base.branches.get('g')!.node as unknown as Box
  const after = applied(tree, stretched(base, 'g', { x, y, w, h, rotation: 90 }, seen(tree)).map(({ id, props }) => ({ op: 'update', id, props })))
  assert.deepEqual(['g', 'a'].map((id) => { const { angle, ...at } = seen(after)(id); return [at.x + at.w / 2, at.y + at.h / 2, angle] }), [[150, 10, 90], [150, 10, 90]])
})
test('a layer that leaves its row stays where it is and as large as it was', () => {
  const tree = page({ card: { layout: 'row', rotation: 0 }, c: { x: 0, y: 0, w: 'fill' } }), where: Where = (id) => (id === 'c' ? { x: 412, y: 160, w: 96, h: 20, angle: 0 } : seen(tree)(id))
  assert.deepEqual(unbound(tree, 'c', where), { x: 12, y: 10, w: 96 })
})
test('a card that is grouped with its badge stays in the row, at its own place', () => {
  const tree = page({ page: { layout: 'row' }, outer: { free: true } }), free = (tree: Tree, id: string) => tree.branches.get(id)!.node.free ?? false
  // In front of the badge there is another card, which stays behind the group.
  const after = applied(tree, grouped(tree, ['a', 'outer'], 'group', seen(tree)))
  assert.deepEqual([free(after, 'group'), kids(after, 'page'), kids(after, 'group')], [false, ['group', 'card', 'b'], ['a', 'outer']])
  const apart = applied(after, ungrouped(after, ['group'], seen(after)).ops)
  assert.deepEqual([free(apart, 'a'), free(apart, 'outer')], [false, true], 'each is as it was')
})
test('only free layers make a free group, and what is in it stays free without it', () => {
  const tree = page({ page: { layout: 'row' }, a: { free: true }, b: { free: true } }), free = (tree: Tree, id: string) => tree.branches.get(id)!.node.free
  const after = still(tree, grouped(tree, ['a', 'b'], 'group', seen(tree)), ['a', 'b'])
  assert.deepEqual([free(after, 'group'), kids(after, 'page')], [true, ['card', 'group', 'outer']])
  const apart = still(after, ungrouped(after, ['group'], seen(after)).ops, ['a', 'b'])
  assert.deepEqual([free(apart, 'a'), free(apart, 'b')], [true, true])
  // An agent can free a group of layers that are not.
  const made = page({ page: { layout: 'row' }, outer: { free: true, rotation: 0 } })
  assert.equal(free(still(made, ungrouped(made, ['outer'], seen(made)).ops, ['d', 'inner']), 'd'), true)
})
test('a side that a group does not stretch keeps its token', () => {
  const tree = grow({ version: 15, name: 'T', tokens: { gap: 20 }, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['g'] }], nodes: { g: box('g', 'group', [5, 5, 100, 50], { children: ['a'] }), a: { ...box('a', 'shape', [10, 0, 40, 30]), y: '$gap', w: '$gap' } } } as unknown as Doc)
  assert.deepEqual(stretched(tree, 'g', { w: 200 }, seen(tree)), [{ id: 'g', props: { w: 200 } }, { id: 'a', props: { x: 20, w: 40, h: 30 } }])
})
