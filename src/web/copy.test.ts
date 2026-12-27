import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clipOf, landed, pasted, readClip, type Clip } from './copy.ts'
import type { Doc } from './generated/Doc.ts'
import type { Op } from './generated/Op.ts'
import type { Where } from './group.ts'
import { applied, grow, type Tree } from './tree.ts'

const frame = (id: string, children: string[], props = {}) => ({ id, name: id, type: 'frame', layout: 'none', x: 0, y: 0, w: 100, h: 100, rotation: 0, children, ...props })
const make = (more: object = {}) => ({
  version: 10, name: 'T', tokens: { brand: '#D6006C', big: 24 }, textStyles: { title: { font: 'Inter', size: '$big', weight: 700, lineHeight: 1.4, letterSpacing: 0, italic: false } },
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
const paste = (what: Clip, { to = tree, design = 'Shop', selection = [] as string[], recent = [] as string[] } = {}) => pasted(to, what, { design, selection, recent }, on(to))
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
  const second = paste(clip('card'), { to: after, selection: first.ids, recent: first.ids })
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
