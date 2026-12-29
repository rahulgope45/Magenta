import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import type { Op } from './generated/Op.ts'
import { alone, applied, beyond, blends, grow, ids, isSlow, layoutAround, layoutOf, overlay, placeAmong, turn, withNew, type Tree } from './tree.ts'
import type { Node } from './node.ts'

const frame = (id: string, children: string[], props = {}) => ({ id, name: id, type: 'frame', children, ...props })
const make = (props: object = {}, tokens = { brand: '#D6006C' }, textStyles = { body: { font: 'Inter', size: 16, weight: 400, lineHeight: 1.4, letterSpacing: 0, italic: false } }) => ({
  version: 15, name: 'T', tokens, textStyles, pages: [{ id: 'canvas', name: 'Page 1', roots: ['a', 'b'] }],
  nodes: { a: frame('a', ['a1', 'a2']), a1: frame('a1', []), a2: frame('a2', [], props), b: frame('b', []) },
}) as unknown as Doc

const [a, b] = [0, 1]
const at = (tree: Tree, ...path: number[]) => path.reduce((branches, i, depth) => (depth ? branches[0]!.children : branches).slice(i, i + 1), tree.roots)[0]!

test('nests the nodes in their order', () => {
  const { roots } = grow(make())
  assert.deepEqual(roots.map((r) => [r.node.id, r.children.map((c) => c.node.id)]), [['a', ['a1', 'a2']], ['b', []]])
})
test('the same design again keeps every object, so nothing is drawn again', () => {
  const first = grow(make()), second = grow(make(), first)
  assert.equal(second.roots, first.roots)
  assert.equal(second.tokens, first.tokens)
})
test('a change renews only the node and the frames around it', () => {
  const first = grow(make()), second = grow(make({ gap: 8 }), first)
  assert.notEqual(at(second, a), at(first, a))
  assert.notEqual(at(second, a, 1), at(first, a, 1))
  assert.equal(at(second, a, 0), at(first, a, 0))
  assert.equal(at(second, b), at(first, b))
})
test('a token change renews the tokens and no nodes', () => {
  const first = grow(make()), second = grow(make({}, { brand: '#0055FF' }), first)
  assert.notEqual(second.tokens, first.tokens)
  assert.equal(second.roots, first.roots)
})
test('a text style change renews the styles and no nodes', () => {
  const first = grow(make()), same = grow(make(), first)
  assert.equal(same.styles, first.styles)
  const second = grow(make({}, undefined, { body: { font: 'Inter', size: 18, weight: 400, lineHeight: 1.4, letterSpacing: 0, italic: false } }), first)
  assert.notEqual(second.styles, first.styles)
  assert.equal(second.roots, first.roots)
  assert.equal(second.tokens, first.tokens)
})
test('moving a node renews the frames it left and joined, not the node', () => {
  const doc = make(), first = grow(doc)
  const second = grow({ ...doc, nodes: { ...doc.nodes, a: frame('a', ['a2']), b: frame('b', ['a1']) } } as unknown as Doc, first)
  assert.equal(second.roots[1]!.children[0], first.roots[0]!.children[0])
  assert.equal(second.roots[0]!.children[0], first.roots[0]!.children[1])
})
test('knows the frame that each node is in', () => {
  const { parents } = grow(make())
  assert.deepEqual([...parents], [['a', null], ['a1', 'a'], ['a2', 'a'], ['b', null]])
})
test('a preview changes one node, and renews only it and the frames around it', () => {
  const tree = grow(make({ gap: 8 })), shown = overlay(tree, { id: 'a2', props: { x: 5 } })
  assert.deepEqual(at(shown, a, 1).node, { ...at(tree, a, 1).node, x: 5 })
  assert.equal(shown.branches.get('a2'), at(shown, a, 1))
  assert.equal(shown.branches.get('a'), at(shown, a))
  assert.notEqual(at(shown, a), at(tree, a))
  assert.equal(at(shown, a, 0), at(tree, a, 0))
  assert.equal(at(shown, b), at(tree, b))
  assert.deepEqual(at(tree, a, 1).node, at(grow(make({ gap: 8 })), a, 1).node, 'the saved tree stays as it is')
})
test('without a preview, or for a node that is gone, the tree is the same', () => {
  const tree = grow(make())
  assert.equal(overlay(tree, null), tree)
  assert.equal(overlay(tree, { id: 'gone', props: { x: 5 } }), tree)
})

test('a design is slow to draw as soon as one layer in it is blurred or glass', () => {
  assert.deepEqual([{}, { blur: 0 }, { blur: 8 }, { glass: 8 }].map((props) => isSlow(grow(make(props)))), [false, false, true, true])
})
test('a layer is turned with the frames around it', () => {
  const tree = grow(make({ rotation: 20 })), all = overlay(tree, { id: 'a', props: { rotation: -50 } })
  assert.deepEqual(['a', 'a1', 'a2', 'b'].map((id) => turn(all, id)), [-50, -50, -30, 0])
})
test('a layer blends with the frames around it', () => {
  const tree = grow(make({ blend: 'normal' })), of = (id: string) => ['a', 'a1', 'b'].map((other) => blends(overlay(tree, { id, props: { blend: 'screen' } }), other))
  assert.deepEqual([of('a'), of('a1'), of('b')], [[true, true, false], [false, true, false], [false, false, true]])
})
test('a layer that is not saved yet is drawn in its place', () => {
  const tree = grow(make()), node = { id: 'new', name: 'New' }
  const ids = (t: Tree, id: string) => t.branches.get(id)!.children.map((c) => c.node.id)
  const between = overlay(tree, { id: 'new', props: node, place: { parent: 'a', index: 1 } })
  assert.deepEqual(ids(between, 'a'), ['a1', 'new', 'a2'])
  assert.equal(between.roots[0], between.branches.get('a'))
  assert.equal(between.parents.get('new'), 'a')
  assert.equal(at(between, b), at(tree, b))
  assert.deepEqual(ids(overlay(tree, { id: 'new', props: node, place: { parent: 'a' } }), 'a'), ['a1', 'a2', 'new'])
  assert.deepEqual(overlay(tree, { id: 'new', props: node, place: { parent: null } }).roots.map((r) => r.node.id), ['a', 'b', 'new'])
  assert.equal(tree.branches.has('new'), false)
})
test('a new layer is not drawn in a frame that is gone, and only once when it is saved', () => {
  const tree = grow(make())
  assert.equal(overlay(tree, { id: 'new', props: {}, place: { parent: 'gone' } }), tree)
  const saved = overlay(tree, { id: 'a1', props: { name: 'Mine' }, place: { parent: 'a' } })
  assert.deepEqual(saved.branches.get('a')!.children.map((c) => c.node.name), ['Mine', 'a2'])
})
test('layers that are still being saved stay, whatever else is changed', () => {
  const tree = grow(make()), made = (id: string, index?: number) => ({ id, props: { id, name: id, type: 'shape' }, place: { parent: 'a', index } })
  const names = (t: Tree) => t.branches.get('a')!.children.map((c) => c.node.name)
  const both = withNew(tree, [made('one', 0), made('two')])
  assert.deepEqual(names(both), ['one', 'a1', 'a2', 'two'])
  // Also when one of them is what is changed, which is a preview without a place.
  assert.deepEqual(names(overlay(both, { id: 'one', props: { name: 'Moved' } })), ['Moved', 'a1', 'a2', 'two'])
  // The design has the last word on a layer that it has.
  assert.deepEqual(names(withNew(tree, [{ ...made('a1'), props: { name: 'Mine' } }])), ['a1', 'a2'])
  assert.equal(withNew(tree, []), tree)
})
test('a preview can change several nodes', () => {
  const tree = grow(make()), shown = overlay(tree, [{ id: 'a1', props: { x: 1 } }, { id: 'gone', props: {} }, { id: 'a2', props: { x: 2 } }, { id: 'b', props: { x: 3 } }])
  assert.deepEqual([at(shown, a, 0), at(shown, a, 1), at(shown, b)].map(({ node }) => node.x), [1, 2, 3])
  assert.equal(shown.branches.get('a'), at(shown, a))
  assert.equal(shown.branches.get('a1'), at(shown, a, 0))
  assert.equal(at(tree, a, 0).node.x, undefined)
  assert.equal(overlay(tree, []), tree)
})
test('knows how the design will be after operations, as Rust does them', () => {
  const tree = grow(make()), of = (ops: Op[]) => { const { roots } = applied(tree, ops), all = (list: typeof roots): unknown => list.map(({ node, children }) => (children.length ? [node.id, all(children)] : node.id)); return all(roots) }
  assert.deepEqual(of([{ op: 'move', id: 'a1', parent: 'a', index: 1 }]), [['a', ['a2', 'a1']], 'b'])
  assert.deepEqual(of([{ op: 'move', id: 'a1', parent: null, index: 1 }, { op: 'delete', id: 'b' }]), [['a', ['a2']], 'a1'])
  const node = { ...at(tree, b).node, id: 'new' } as Node
  assert.deepEqual(of([{ op: 'create', node, parent: 'b' }, { op: 'move', id: 'a', parent: 'new' }]), [['b', [['new', [['a', ['a1', 'a2']]]]]]])
  assert.equal(applied(tree, [{ op: 'update', id: 'a1', props: { x: 9, name: null } }]).branches.get('a1')!.node.x, 9)
  assert.deepEqual(applied(tree, []).branches.get('a')!.node, at(tree, a).node)
})
test('a property that is cleared gets the default of Rust, and one that has none goes away', () => {
  const tree = grow({ version: 15, name: 'T', tokens: {}, textStyles: { body: { font: 'Lora', size: 40, weight: 600 } }, pages: [{ id: 'canvas', name: 'Page 1', roots: ['s', 't'] }], nodes: { s: { id: 's', name: 's', type: 'shape', x: 5, w: 20, strokeWidth: 9, stroke: '#000000' }, t: { id: 't', name: 't', type: 'text', text: 'Hi', w: 40, style: 'body' } } } as unknown as Doc)
  const after = applied(tree, [{ op: 'update', id: 's', props: { x: null, w: null, strokeWidth: null, stroke: null, name: null } }, { op: 'update', id: 't', props: { w: null, style: null, text: null } }])
  const s = after.branches.get('s')!.node as unknown as Record<string, unknown>, t = after.branches.get('t')!.node as unknown as Record<string, unknown>
  assert.deepEqual([s.x, s.w, s.strokeWidth, 'stroke' in s, s.name], [0, 100, 1, false, 's'])
  // Without its style, a text keeps the letters it had from there. Rust refuses a text without words.
  assert.deepEqual([t.w, 'style' in t, t.font, t.size, t.weight, t.lineHeight, t.text], ['hug', false, 'Lora', 40, 600, 1.4, 'Hi'])
  const larger = applied(tree, [{ op: 'update', id: 't', props: { size: 50, style: null } }]).branches.get('t')!.node as unknown as Record<string, unknown>
  assert.deepEqual([larger.font, larger.size], ['Lora', 50])
})
test('a new layer has the defaults for what it does not say', () => {
  const after = applied(grow(make()), [{ op: 'create', parent: 'a', node: { id: 'photo', name: 'P', type: 'frame', w: 30, h: 20 } as unknown as Node }]).branches.get('photo')!.node as unknown as Record<string, unknown>
  assert.deepEqual([after.x, after.w, after.layout, after.shadows], [0, 30, 'none', []])
})
test('a layer that is exported alone keeps its size, but not its place or anything around it', () => {
  const tree = grow({ version: 15, name: 'T', tokens: { c: '#000000' }, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['page'] }], nodes: { page: frame('page', ['row'], { opacity: 0.5, rotation: 10 }), row: frame('row', ['a'], { x: 10.4, y: 3, w: 'fill', h: 'hug', rotation: 5 }), a: frame('a', []) } } as unknown as Doc)
  const one = alone(tree, 'row', { w: 320.5, h: 40 }), { node, children } = one.roots[0]!
  assert.deepEqual([one.roots.length, node.w, (node as { h: unknown }).h, node.rotation, children.length], [1, 320.5, 'hug', 5, 1])
  // A box that is not on a whole pixel would have an edge that can be seen through.
  assert.deepEqual([node.x, node.y], [0, 0])
  assert.deepEqual([turn(one, 'a'), one.branches.has('page'), one.tokens], [5, false, tree.tokens])
})
test('knows how far a layer paints beyond each side of its box', () => {
  const shadow = { x: -2, y: 4, blur: 16, spread: 1, color: '#000000' }
  const tree = grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['a', 'l', 'plain', 't'] }], nodes: { a: frame('a', [], { blur: 9, shadows: [shadow, { ...shadow, x: 30, blur: 0, spread: -50 }] }), l: { id: 'l', type: 'line', strokeWidth: 2, end: 'arrow' }, plain: { id: 'plain', type: 'line', strokeWidth: 2, start: 'none', end: 'none' }, t: { id: 't', type: 'text' } } } as unknown as Doc)
  // An arrow on a line of 2 is 10 high, and a line without one has nothing outside it. Rust counts the blur itself.
  assert.deepEqual(['a', 'l', 'plain', 't'].map((id) => beyond(tree, id)), [[19, 13, 15, 21], [0, 4, 0, 4], [0, 0, 0, 0], [0, 0, 0, 0]])
  // What the window has seen of the letters or the lines of it.
  assert.deepEqual(beyond(tree, 't', { ink: [0, 1, 2, 3] }), [0, 1, 2, 3])
})
test('how far a layer paints beyond its box turns with it and with the frames around it', () => {
  const tree = grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['page'] }], nodes: { page: frame('page', ['a'], { rotation: 45 }), a: frame('a', [], { rotation: 45, shadows: [{ x: 20, y: 5, blur: 0, spread: 0, color: '#000000' }] }) } } as unknown as Doc)
  // A quarter turn: what was on the right is below now.
  assert.deepEqual(beyond(tree, 'a').map(Math.round), [5, 0, 0, 20])
  assert.deepEqual(beyond(tree, 'a', { angle: 0 }), [0, 0, 20, 5])
  // The corner of a square that is turned halfway.
  const half = beyond(overlay(tree, { id: 'a', props: { rotation: 0, shadows: [{ x: 20, y: 20, blur: 2, spread: 0, color: '#000000' }] } }), 'a')
  assert.deepEqual(half.map((side) => Math.round(side * 100) / 100), [2, 0, 2, 30.28])
})
const two = { ...make(), pages: [{ id: 'canvas', name: 'Page 1', roots: ['a'] }, { id: 'second', name: 'Page 2', roots: ['b'] }] } as unknown as Doc
test('a tree has one page, and knows the names and ids of all', () => {
  const first = grow(two), second = grow(two, first, 'second')
  assert.deepEqual([first, second].map(({ page, roots, branches }) => [page, roots.map(({ node }) => node.id), branches.size]), [['canvas', ['a'], 3], ['second', ['b'], 1]])
  assert.deepEqual(first.pages, [{ id: 'canvas', name: 'Page 1' }, { id: 'second', name: 'Page 2' }])
  assert.equal(second.pages, first.pages, 'so that the list is not drawn again')
  // An id on another page is not free, and neither is that of a page.
  assert.deepEqual(['a', 'b', 'second', 'c'].map((id) => ids(first).has(id)), [true, true, true, false])
  assert.equal(ids(overlay(first, { id: 'c', props: { name: 'C' }, place: { parent: null } })).has('c'), true)
  // A page that is gone by now.
  assert.equal(grow(two, first, 'gone').page, 'canvas')
})
test('a layer that goes to another page is no longer in the tree', () => {
  const tree = grow(two), after = applied(tree, [{ op: 'move', id: 'a1', parent: 'second' }, { op: 'update', id: 'a1', props: { x: 5 } }, { op: 'move', id: 'a2', parent: 'canvas' }])
  assert.deepEqual([after.branches.has('a1'), after.roots.map(({ node }) => node.id), after.page], [false, ['a', 'a2'], 'canvas'])
})
test('a new layer that is saved already on another page is not drawn on this one', () => {
  assert.equal(withNew(grow(two), [{ id: 'b', props: { name: 'B' }, place: { parent: null } }]).roots.length, 1)
})
test('no layout decides where a free layer is, but it is still in that row', () => {
  const doc = make({ free: true })
  Object.assign(doc.nodes.a!, { layout: 'row' })
  const tree = grow(doc)
  assert.deepEqual(['a1', 'a2', 'b'].map((id) => layoutAround(tree, id)), ['row', 'none', 'none'])
  assert.deepEqual(['a1', 'a2', 'b'].map((id) => layoutOf(tree, id)), ['row', 'row', 'none'])
})
test('a place in a row does not count the free layers', () => {
  const list = [true, false, true, false, true].map((free, i) => ({ id: `${i}`, free })) as unknown as Node[]
  assert.deepEqual([0, 1, 2].map((place) => placeAmong(list, place)), [1, 3, 4], 'the last one goes under the free layer on top')
  assert.deepEqual([placeAmong([], 0), placeAmong(list.slice(0, 1), 0)], [0, 1], 'a background stays at the back')
})
const spaced = (margin = 48, more: object = {}) => grow(make({ x: '$margin', y: 5, w: '$margin', ...more }, { margin } as never))
const boxOf = (tree: Tree, id = 'a2') => { const { node, saved } = tree.branches.get(id)! as unknown as Record<'node' | 'saved', Record<string, unknown>>; return [node.x, node.w, saved.x, saved.w] }
test('tokens of a place and a size are numbers in the tree, which also keeps what was saved', () => {
  assert.deepEqual(boxOf(spaced()), [48, 48, '$margin', '$margin'])
  const plain = grow(make()).branches.get('a1')!
  assert.equal(plain.node, plain.saved, 'nothing is copied without a token')
})
test('another value of a token moves the layers that use it, and no others', () => {
  const first = spaced(), same = grow(make({ x: '$margin', y: 5, w: '$margin' }, { margin: 48 } as never), first), second = grow(make({ x: '$margin', y: 5, w: '$margin' }, { margin: 64 } as never), first)
  assert.equal(same.roots, first.roots)
  assert.deepEqual(boxOf(second), [64, 64, '$margin', '$margin'])
  assert.notEqual(second.branches.get('a'), first.branches.get('a'), 'the frame around it is drawn again')
  assert.equal(second.branches.get('a1'), first.branches.get('a1'))
})
test('a change that is not saved yet can use a token, or take one away', () => {
  assert.deepEqual(boxOf(overlay(spaced(), { id: 'a2', props: { x: 7 } })), [7, 48, 7, '$margin'])
  assert.deepEqual(boxOf(overlay(spaced(48, { x: 1 }), { id: 'a2', props: { x: '$margin' } })), [48, 48, '$margin', '$margin'])
  assert.deepEqual(boxOf(overlay(spaced(), { id: 'c', props: { x: '$margin', w: 3 }, place: { parent: 'a' } }), 'c'), [48, 3, '$margin', 3])
})
test('after an operation the other sides keep their tokens', () => {
  assert.deepEqual(boxOf(applied(spaced(), [{ op: 'update', id: 'a2', props: { x: 7 } }])), [7, 48, 7, '$margin'])
  assert.deepEqual(boxOf(applied(spaced(48, { x: 1 }), [{ op: 'update', id: 'a2', props: { x: '$margin' } }])), [48, 48, '$margin', '$margin'])
})
