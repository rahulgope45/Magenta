import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import type { Node } from './generated/Node.ts'
import { icon, around, rows } from './layers.ts'
import { grow } from './tree.ts'

const frame = (id: string, layout: string, children: string[]) => ({ id, name: id, type: 'frame', layout, children })
const text = (id: string) => ({ id, name: id, type: 'text' })
const tree = grow({
  version: 11, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['home', 'about'] }],
  nodes: {
    home: frame('home', 'none', ['photo', 'card']), photo: frame('photo', 'none', []), card: frame('card', 'column', ['title', 'price']),
    title: text('title'), price: text('price'), about: frame('about', 'row', ['icon']), icon: { id: 'icon', name: 'icon', type: 'vector' },
  },
} as unknown as Doc)
const shown = (...open: string[]) => rows(tree.roots, new Set(open)).map(({ branch, depth }) => `${depth} ${branch.node.id}`)

test('a new design is folded to its pages, the front one first', () => {
  assert.deepEqual(shown(), ['0 about', '0 home'])
})
test('an open frame has the front layer first, as layers lie on top of each other', () => {
  assert.deepEqual(shown('home'), ['0 about', '0 home', '1 card', '1 photo'])
})
test('a row or column is in reading order, because nothing in it overlaps', () => {
  assert.deepEqual(shown('home', 'card'), ['0 about', '0 home', '1 card', '2 title', '2 price', '1 photo'])
})
test('what is open in a folded frame stays out of the list', () => {
  assert.deepEqual(shown('card'), ['0 about', '0 home'])
})
test('says which frames can be opened, and which are', () => {
  const found = rows(tree.roots, new Set(['home'])).map(({ branch, open }) => [branch.node.id, open])
  assert.deepEqual(found, [['about', false], ['home', true], ['card', false], ['photo', null]])
})
test('finds the frames around a layer, which have to be open to show it', () => {
  assert.deepEqual(around(tree, 'title'), ['card', 'home'])
  assert.deepEqual(around(tree, 'home'), [])
  assert.deepEqual(around(tree, 'gone'), [])
})
test('an icon says what a layer is, and how a frame lays out what is in it', () => {
  assert.deepEqual(['home', 'about', 'card', 'title', 'icon'].map((id) => icon(tree.branches.get(id)!.node)), ['frame', 'row', 'column', 'text', 'vector'])
  const of = (props: object) => icon({ id: 'a', name: 'A', ...props } as unknown as Node)
  assert.deepEqual([of({ type: 'shape', kind: 'rectangle' }), of({ type: 'shape', kind: 'ellipse' })], ['rectangle', 'ellipse'])
  assert.deepEqual([['none', 'none'], ['none', 'arrow'], ['arrow', 'none']].map(([start, end]) => of({ type: 'line', start, end })), ['line', 'arrow', 'arrow'])
})
