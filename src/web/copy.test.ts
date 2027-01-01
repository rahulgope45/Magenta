import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clipOf, landed, pasted, readClip, type Clip } from './copy.ts'
import type { Doc } from './generated/Doc.ts'
import type { Op } from './generated/Op.ts'
import type { Where } from './group.ts'
import { applied, grow, type Tree } from './tree.ts'

const frame = (id: string, children: string[], props = {}) => ({ id, name: id, type: 'frame', layout: 'none', x: 0, y: 0, w: 100, h: 100, rotation: 0, children, ...props })
const make = (more: object = {}) => ({
  version: 15, name: 'T', tokens: { brand: '#D6006C', big: 24 }, textStyles: { title: { font: 'Inter', size: '$big', weight: 700, lineHeight: 1.4, letterSpacing: 0, italic: false } },
  pages: [{ id: 'canvas', name: 'Page 1', roots: ['home', 'loose'] }, { id: 'other', name: 'Page 2', roots: ['cart'] }],
  nodes: {
    home: frame('home', ['card', 'g', 'row'], { w: 400, h: 300 }), card: frame('card', ['t'], { x: 20, y: 30, fill: '$brand', shadows: [{ color: '$brand', x: 0, y: 1, blur: 2, spread: 0 }] }),
    t: { id: 't', name: '$brand', type: 'text', text: '$brand', x: 5, y: 5, w: 50, h: 20, rotation: 0, color: '$brand', style: 'title', accents: [] },
    g: { id: 'g', name: 'g', type: 'group', x: 200, y: 0, w: 50, h: 50, rotation: 0, children: ['g1'] }, g1: frame('g1', [], { w: 50, h: 50 }),
    row: frame('row', ['r1', 'r-2'], { layout: 'row', y: 200 }), r1: frame('r1', [], { w: 'fill', h: 20 }), 'r-2': frame('r-2', []),
    loose: { id: 'loose', name: 'loose', type: 'shape', kind: 'ellipse', x: 500, y: 0, w: 50, h: 50, rotation: 0 }, cart: frame('cart', []),
  }, ...more,
}) as unknown as Doc
const tree = grow(make())
/** Nothing is turned here, so a place on the canvas is a sum. */
const on = (tree: Tree): Where => (id) => {
  const { node } = tree.branches.get(id)!, parent = tree.parents.get(id), { x, y } = parent ? on(tree)(parent) : { x: 0, y: 0 }
  return { x: x + node.x, y: y + node.y, w: typeof node.w === 'number' ? node.w : 60, h: 'h' in node && typeof node.h === 'number' ? node.h : 40, angle: node.rotation }
}
const where = on(tree), clip = (...ids: string[]) => clipOf(tree, ids, where, 'Shop')
const paste = (what: Clip, { to = tree, design = 'Shop', selection = [] as string[], recent = undefined as { ids: string[]; into: string | null } | undefined } = {}) => pasted(to, what, { design, selection, recent }, on(to))
const places = (ops: Op[]) => ops.flatMap((op) => (op.op === 'create' ? [[op.node.id, op.parent, op.index, op.node.x, op.node.y]] : []))

test('a copy has all that is in the layers, back to front, and no layer twice', () => {
  const { layers } = clip('loose', 'card', 't')
  assert.deepEqual(layers.map(({ branch, parent }) => [branch.node.id, parent, branch.children.map(({ node }) => node.id)]), [['card', 'home', ['t']], ['loose', null, []]])
})
test('what comes from the clipboard is read, and anything else is not ours', () => {
  const own = clip('card')
  assert.deepEqual(readClip(JSON.stringify(own)), JSON.parse(JSON.stringify(own)))
  for (const other of ['', 'words', '{}', '[]', 'null', '{"magenta":1}', '{"magenta":1,"layers":[]}', '{"magenta":2,"layers":[1]}']) assert.equal(readClip(other), null, other)
})
test('a copy lands next to the original, with ids of its own and all that is in it', () => {
  const { ops, ids } = paste(clip('card'), { selection: ['card'] })
  assert.deepEqual(ids, ['card-2'])
  assert.deepEqual(places(ops), [['card-2', 'home', undefined, 30, 40], ['t-2', 'card-2', undefined, 5, 5]])
  assert.deepEqual((ops[0] as { node: { children: string[] } }).node.children, [])
  assert.equal(applied(tree, ops).branches.get('card-2')!.children.length, 1)
})
test('each next copy goes on from there, also when the one before is selected', () => {
  const first = paste(clip('card'), { selection: ['card'] }), after = applied(tree, first.ops)
  assert.equal(after.branches.get('card-2')!.node.name, 'card')
  const second = paste(clip('card'), { to: after, selection: first.ids, recent: first })
  assert.deepEqual(places(second.ops)[0], ['card-3', 'home', undefined, 40, 50])
})
test('what was cut comes back to where it was', () => {
  const cut = applied(tree, [{ op: 'delete', id: 'card' }])
  assert.deepEqual(places(paste(clip('card'), { to: { ...cut, taken: new Set(['home', 'g', 'g1']) } }).ops)[0], ['card', 'home', undefined, 20, 30])
})
test('in a row a copy comes right after the original', () => {
  assert.deepEqual(places(paste(clip('r1')).ops)[0]!.slice(0, 3), ['r1-2', 'row', 1])
  assert.deepEqual(places(paste(clip('r1', 'r-2')).ops).map((one) => one.slice(0, 3)), [['r1-2', 'row', 2], ['r', 'row', 3]])
  const { node } = paste(clip('r1')).ops[0] as { node: { w: unknown } }
  assert.equal(node.w, 'fill', 'it is in the same row')
})
test('a copy of a layer in a group is in that group', () => {
  assert.deepEqual(places(paste(clip('g1')).ops)[0], ['g1-2', 'g', undefined, 10, 10])
})
test('a screen lands to the right of the others, and several stay as they were to each other', () => {
  assert.deepEqual(places(paste(clip('home')).ops)[0], ['home-2', null, undefined, 630, 0], 'after the loose one, with room between them')
  assert.deepEqual(places(paste(clip('loose')).ops)[0], ['loose-2', null, undefined, 510, 10], 'but not a shape')
})
test('with another frame selected a copy lands in the middle of it', () => {
  assert.deepEqual(places(paste(clip('loose'), { selection: ['card'] }).ops)[0], ['loose-2', 'card', undefined, 25, 25])
  assert.deepEqual(places(paste(clip('loose'), { selection: ['row'] }).ops)[0]!.slice(0, 3), ['loose-2', 'row', 2])
  // What it filled is not there.
  assert.equal((paste(clip('r1'), { selection: ['card'] }).ops[0] as { node: { w: unknown } }).node.w, 60)
  assert.equal(places(paste(clip('home'), { selection: ['card'] }).ops)[0]![1], null, 'but not something that is larger')
})
test('on another page it is at the same place, where nothing else is', () => {
  const other = grow(make(), undefined, 'other')
  assert.deepEqual(places(paste(clip('t'), { to: other }).ops)[0], ['t-2', null, undefined, 25, 35])
  assert.deepEqual(places(paste(clip('home'), { to: other }).ops)[0], ['home-2', null, undefined, 180, 0], 'a screen is there already')
})
test('in another design it looks the same, also without the tokens and styles', () => {
  const none = grow(make({ tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: [] }], nodes: {} }))
  const [card, t] = paste(clip('card'), { to: none, design: 'Brand' }).ops.map((op) => (op as { node: Record<string, unknown> }).node)
  assert.deepEqual([card!.id, card!.fill, card!.shadows], ['card', '#D6006C', [{ color: '#D6006C', x: 0, y: 1, blur: 2, spread: 0 }]])
  assert.deepEqual([t!.color, t!.style, t!.size, t!.weight, t!.text, t!.name], ['#D6006C', undefined, 24, 700, '$brand', '$brand'])
  // One that is there is used, unless it is another kind of value.
  const some = grow(make({ tokens: { brand: '#000000', big: '#FFFFFF' }, textStyles: {} }))
  const [, text] = paste(clip('card'), { to: some, design: 'Brand' }).ops.map((op) => (op as { node: Record<string, unknown> }).node)
  assert.deepEqual([text!.color, text!.size], ['$brand', 24])
})
test('a layer of another design does not go into a frame that only has the same id', () => {
  assert.equal(places(paste(clip('t'), { design: 'Brand' }).ops)[0]![1], null)
})
test('a copy that is dragged goes where it is dropped, and the original stays', () => {
  const { ops, ids } = landed(tree, clip('card'), { parent: 'home' }, { x: 100.4, y: 5 }, where)
  assert.deepEqual([ids, places(ops)[0]], [['card-2'], ['card-2', 'home', undefined, 120, 35]])
  assert.deepEqual(places(landed(tree, clip('loose'), { parent: 'home' }, { x: -300, y: 10 }, where).ops)[0], ['loose-2', 'home', undefined, 200, 10])
  assert.deepEqual(places(landed(tree, clip('card', 'loose'), { parent: 'row', index: 1 }, { x: 0, y: 0 }, where).ops).filter(([, parent]) => parent === 'row').map(([id, , index]) => [id, index]), [['card-2', 1], ['loose-2', 2]])
  assert.deepEqual(places(landed(tree, clip('card'), { parent: 'other', page: true }, { x: 0, y: 0 }, where).ops)[0], ['card-2', 'other', undefined, 20, 30])
})
test('pasting again goes on in the same frame, not exactly on the copy before', () => {
  const first = paste(clip('loose'), { selection: ['card'] }), after = applied(tree, first.ops)
  assert.equal(first.into, 'card')
  const second = paste(clip('loose'), { to: after, selection: first.ids, recent: first })
  assert.deepEqual([places(second.ops)[0], second.into], [['loose-3', 'card', undefined, 35, 35], 'card'])
  assert.deepEqual(places(paste(clip('loose'), { to: after, selection: ['card'], recent: first }).ops)[0], ['loose-3', 'card', undefined, 35, 35], 'also with the frame selected again')
  const both = paste(clip('g1', 'loose'), { selection: ['home'] }), then = applied(tree, both.ops)
  assert.deepEqual(places(paste(clip('g1', 'loose'), { to: then, selection: both.ids, recent: both }).ops).map(([, parent]) => parent), ['home', 'home'], 'and several of them')
  const row = paste(clip('loose'), { selection: ['row'] })
  assert.deepEqual(places(paste(clip('loose'), { to: applied(tree, row.ops), selection: row.ids, recent: row }).ops)[0]!.slice(0, 3), ['loose-3', 'row', 3])
})
test('a copy of what was just pasted lands next to that, and another selection counts again', () => {
  const first = paste(clip('loose'), { selection: ['card'] }), after = applied(tree, first.ops)
  const own = clipOf(after, first.ids, on(after), 'Shop')
  assert.deepEqual(places(paste(own, { to: after, selection: first.ids, recent: first }).ops)[0], ['loose-3', 'card', undefined, 35, 35])
  assert.equal(places(paste(clip('loose'), { to: after, selection: ['t'], recent: first }).ops)[0]![1], null)
})
test('what was cut from a row comes back to its place there', () => {
  const without = (...ids: string[]) => applied(tree, ids.map((id) => ({ op: 'delete' as const, id })))
  assert.equal(places(paste(clip('r1'), { to: without('r1') }).ops)[0]![2], 0)
  assert.equal(places(paste(clip('r-2'), { to: without('r-2') }).ops)[0]![2], 1)
  assert.deepEqual(places(paste(clip('r1', 'r-2'), { to: without('r1', 'r-2') }).ops).map(([, , index]) => index), [0, 1])
  assert.equal(places(paste(clip('r-2'), { to: without('r1', 'r-2') }).ops)[0]![2], 0, 'or to the end of what is left')
})
test('what was cut from a group comes back to where it was, though the group fits again', () => {
  const group = (nodes: object, children: string[], props: object) => grow(make({ pages: [{ id: 'canvas', name: 'Page 1', roots: ['g'] }], nodes: { g: { id: 'g', name: 'g', type: 'group', y: 0, h: 50, rotation: 0, children, ...props }, ...nodes } }))
  const before = group({ a: frame('a', [], { w: 50, h: 50 }), b: frame('b', [], { x: 100, w: 50, h: 50 }) }, ['a', 'b'], { x: 0, w: 150 })
  const after = group({ b: frame('b', [], { w: 50, h: 50 }) }, ['b'], { x: 100, w: 50 })
  const cut = clipOf(before, ['a'], on(before), 'Shop')
  assert.deepEqual(places(paste(cut, { to: { ...after, taken: new Set(['g', 'b']) } }).ops)[0], ['a', 'g', undefined, -100, 0])
  // The original is there, but its place in the group is another one by now.
  assert.deepEqual(places(paste(clipOf(before, ['b'], on(before), 'Shop'), { to: after }).ops)[0], ['b-2', 'g', undefined, 10, 10])
})
test('a layer with the longest id can be copied', () => {
  const long = 'x'.repeat(64), to = grow(make({ pages: [{ id: 'canvas', name: 'Page 1', roots: [long] }], nodes: { [long]: frame(long, []) } }))
  const first = paste(clipOf(to, [long], on(to), 'Shop'), { to }), second = paste(clipOf(to, [long], on(to), 'Shop'), { to: applied(to, first.ops) })
  assert.ok([...first.ids, ...second.ids].every((id) => id.length <= 64), first.ids[0])
  assert.notEqual(first.ids[0], second.ids[0])
})
test('layers from a turned frame stay as they were to each other in another one', () => {
  const to = grow(make({ pages: [{ id: 'canvas', name: 'Page 1', roots: ['tilt', 'big'] }], nodes: { tilt: frame('tilt', ['one', 'two'], { rotation: 90 }), one: frame('one', [], { w: 20, h: 10 }), two: frame('two', [], { w: 20, h: 10, x: 30 }), big: frame('big', [], { w: 400, h: 400 }) } }))
  // Next to each other in the frame, so below each other on the canvas. A box is given as if it was upright.
  const at: Record<string, ReturnType<Where>> = { one: { x: 85, y: 5, w: 20, h: 10, angle: 90 }, two: { x: 85, y: 35, w: 20, h: 10, angle: 90 }, big: { x: 0, y: 0, w: 400, h: 400, angle: 0 } }
  const { ops } = pasted(to, clipOf(to, ['one', 'two'], (id) => at[id]!, 'Shop'), { design: 'Shop', selection: ['big'] }, (id) => at[id]!)
  assert.deepEqual(places(ops), [['one-2', 'big', undefined, 175, 195], ['two-2', 'big', undefined, 205, 195]])
  assert.deepEqual(ops.map((op) => (op as { node: { rotation: number } }).node.rotation), [0, 0])
})
test('a copy of a free layer in a row lies next to it, on top', () => {
  const doc = make(), row = doc.nodes.row as unknown as { children: string[] }
  row.children = ['r1', 'photo', 'r-2']
  doc.nodes.photo = { ...frame('photo', [], { x: 7, y: 8, free: true }) } as never
  const tree = grow(doc), photo = clipOf(tree, ['photo'], on(tree), 'Shop'), { ops } = paste(photo, { to: tree })
  assert.deepEqual(places(ops)[0], ['photo-2', 'row', undefined, 17, 18])
  assert.deepEqual(places(paste(photo, { to: tree, selection: ['home'] }).ops)[0]!.slice(1, 3), ['home', undefined])
})
test('a copy keeps the tokens of its size, and those of its place where that is the same', () => {
  const doc = make({ tokens: { brand: '#D6006C', big: 24, pad: 20 } })
  Object.assign(doc.nodes.card!, { x: '$pad', w: '$pad' })
  const tree = grow(doc), card = clipOf(tree, ['card'], on(tree), 'Shop'), first = (ops: Op[]) => { const { x, y, w } = (ops[0] as { node: Record<string, unknown> }).node; return [x, y, w] }
  assert.deepEqual(first(paste(card, { to: tree }).ops), [30, 40, '$pad'])
  const cut = applied(tree, [{ op: 'delete', id: 'card' }])
  assert.deepEqual(first(paste(card, { to: { ...cut, taken: new Set(['home', 'g', 'g1']) } }).ops), ['$pad', 30, '$pad'], 'it was cut')
  // Another design does not have it, or has another number there.
  const none = (tokens: object) => grow(make({ tokens, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: [] }], nodes: {} }))
  assert.deepEqual(first(paste(card, { to: none({}), design: 'Brand' }).ops), [20, 30, 20])
  assert.deepEqual(first(paste(card, { to: none({ pad: 5 }), design: 'Brand' }).ops), [20, 30, '$pad'])
})
test('a free layer that was cut out of a row comes back exactly to where it was', () => {
  const hero = (children: string[]) => {
    const doc = make(), row = doc.nodes.row as unknown as { children: string[] }
    row.children = children
    Object.assign(doc.nodes, { photo: frame('photo', [], { free: true }), shade: frame('shade', [], { free: true }) })
    return grow(doc)
  }
  const tree = hero(['photo', 'shade', 'r1', 'r-2'])
  const back = (...ids: string[]) => {
    const left = applied(tree, ids.map((id) => ({ op: 'delete', id }))), cut = { ...left, taken: new Set([...left.taken].filter((id) => !ids.includes(id))) }
    const { ops } = paste(clipOf(tree, ids, on(tree), 'Shop'), { to: cut })
    return [places(ops).map(([id, , , x, y]) => [id, x, y]), applied(cut, ops).branches.get('row')!.children.map(({ node }) => node.id)]
  }
  assert.deepEqual(back('photo'), [[['photo', 0, 0]], ['photo', 'shade', 'r1', 'r-2']], 'under the others, and not moved because they are at 0 too')
  assert.deepEqual(back('shade', 'r1')[1], ['photo', 'shade', 'r1', 'r-2'])
  // The place that is saved for one in the row says nothing.
  const one = hero(['photo', 'r1']), other = clipOf(tree, ['loose'], on(tree), 'Shop')
  Object.assign(other.layers[0]!.branch.node, { free: true })
  const { x, y } = one.branches.get('r1')!.node
  assert.deepEqual([x, y], [0, 0])
  assert.deepEqual(places(paste(clipOf(one, ['photo'], on(one), 'Shop'), { to: one }).ops)[0]!.slice(3), [10, 10], 'but a copy lies next to the original')
})
test('a copy in a row comes after the original, not after a free layer that is copied too', () => {
  const doc = make()
  ;(doc.nodes.row as unknown as { children: string[] }).children = ['r1', 'r-2', 'badge']
  Object.assign(doc.nodes, { badge: frame('badge', [], { free: true, x: 3 }) })
  const tree = grow(doc), after = applied(tree, paste(clipOf(tree, ['r1', 'badge'], on(tree), 'Shop'), { to: tree }).ops)
  assert.deepEqual(after.branches.get('row')!.children.map(({ node }) => node.id), ['r1', 'r1-2', 'r-2', 'badge', 'badge-2'])
})
