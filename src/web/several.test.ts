import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import type { Box } from './drag.ts'
import type { Node } from './node.ts'
import { gathered, gatheredInLine, isEmpty, joined, outermost, toggled, touched } from './several.ts'
import { grow } from './tree.ts'

const node = (id: string, type: string, children?: string[]) => ({ id, name: id, type, ...(children && { children }) })
const tree = grow({
  version: 11, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['page', 'blank', 'note'] }],
  nodes: { page: node('page', 'frame', ['title', 'card']), title: node('title', 'text'), card: node('card', 'frame', ['label']), label: node('label', 'text'), blank: node('blank', 'frame', []), note: node('note', 'text') },
} as unknown as Doc)

test('Shift adds a layer, or takes it out again', () => {
  assert.deepEqual(toggled(tree, [], 'title'), ['title'])
  assert.deepEqual(toggled(tree, ['title'], 'card'), ['title', 'card'])
  assert.deepEqual(toggled(tree, ['title', 'card'], 'title'), ['card'])
})
test('a layer and one that is in it are never selected together', () => {
  assert.deepEqual(toggled(tree, ['title', 'card'], 'label'), ['title', 'label'])
  assert.deepEqual(toggled(tree, ['label', 'note'], 'page'), ['note', 'page'])
  assert.deepEqual(joined(tree, ['card'], ['card', 'note']), ['card', 'note'])
  // An agent can move one into the other after they were selected.
  assert.deepEqual(outermost(tree, ['label', 'card', 'gone', 'note']), ['card', 'note'])
})
test('the background of a page with layers in it is an empty spot, unless the page is selected', () => {
  assert.deepEqual([null, 'page', 'blank', 'card', 'note'].map((id) => isEmpty(tree, id, [])), [true, true, false, false, false])
  assert.equal(isEmpty(tree, 'page', ['page']), false)
})
test('a box selects what it touches in a page, and the page when all of it is in the box', () => {
  const boxes: Record<string, Box> = {
    page: { x: 0, y: 0, w: 100, h: 100 }, title: { x: 10, y: 10, w: 50, h: 10 }, card: { x: 10, y: 50, w: 50, h: 40 },
    label: { x: 12, y: 52, w: 10, h: 10 }, blank: { x: 200, y: 0, w: 100, h: 100 }, note: { x: 400, y: 0, w: 10, h: 10 },
  }
  const of = (x: number, y: number, w: number, h: number) => touched(tree, { x, y, w, h }, (id) => boxes[id]!)
  assert.deepEqual(of(5, 5, 20, 20), ['title'])
  assert.deepEqual(of(5, 5, 20, 60), ['title', 'card'])
  assert.deepEqual(of(70, 5, 20, 20), [])
  assert.deepEqual(of(70, 5, 140, 20), ['blank'])
  assert.deepEqual(of(-5, -5, 500, 120), ['page', 'blank', 'note'])
})
test('several layers that are dragged in a row stay together, in their order', () => {
  const list = ['a', 'b', 'c', 'd', 'e']
  /** Does the moves as Rust does, which does not count the layer itself. */
  const after = (dragged: string[], index: number) => gathered('row', list, dragged, index).reduce((now, { id, index }) => now.filter((one) => one !== id).toSpliced(index!, 0, id), list).join('')
  assert.equal(after(['a', 'c'], 3), 'bdeac')
  assert.equal(after(['e', 'b'], 0), 'beacd')
  assert.equal(after(['a', 'e'], 1), 'baecd')
  assert.equal(after(['b', 'c', 'd'], 1), 'abcde')
  assert.deepEqual(gathered('row', list, ['b', 'c'], 1), [])
  assert.deepEqual(gathered('row', list, ['b'], 0), [{ id: 'b', parent: 'row', index: 0 }])
})
test('a box does not select what the page cuts off', () => {
  const page = (clip: boolean) => grow({ version: 11, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: ['p'] }], nodes: { p: { ...node('p', 'frame', ['wide', 'gone']), clip }, wide: node('wide', 'shape'), gone: node('gone', 'shape') } } as unknown as Doc)
  const boxes: Record<string, Box> = { p: { x: 0, y: 0, w: 100, h: 100 }, wide: { x: 50, y: 10, w: 300, h: 20 }, gone: { x: 200, y: 50, w: 20, h: 20 } }
  const of = (clip: boolean, x: number) => touched(page(clip), { x, y: 0, w: 60, h: 90 }, (id) => boxes[id]!)
  assert.deepEqual([of(true, 180), of(true, 80), of(false, 180)], [[], ['wide'], ['wide', 'gone']])
})
test('in a row with free layers, only another order is a move', () => {
  const row = (names: string) => names.split('').map((id) => ({ id, free: id === id.toUpperCase() })) as unknown as Node[]
  const after = (names: string, dragged: string, place: number) => gatheredInLine('row', row(names), dragged.split(''), place).reduce((now, { id, index }) => now.filter((one) => one !== id).toSpliced(index, 0, id), names.split('')).join('')
  // A badge on a card stays over it.
  for (const [names, dragged, place] of [['aB', 'a', 0], ['aBc', 'a', 0], ['aBc', 'c', 1], ['PaBc', 'ac', 0], ['Pa', 'a', 0]] as const) assert.deepEqual(gatheredInLine('row', row(names), dragged.split(''), place), [], names)
  assert.deepEqual([after('Pabc', 'c', 0), after('PabT', 'a', 1), after('PaBc', 'c', 0), after('PaBc', 'a', 1)], ['Pcab', 'PbaT', 'PcaB', 'PBca'])
})
