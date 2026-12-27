import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import { bounds, meant } from './group.ts'
import { grow } from './tree.ts'

const node = (id: string, type: string, children?: string[]) => ({ id, name: id, type, ...(children && { children }) })
/** A page with a text, and a group that holds a box, a card with a label, and a group with a dot. */
const tree = grow({
  version: 8, name: 'T', tokens: {}, textStyles: {}, roots: ['page'],
  nodes: {
    page: node('page', 'frame', ['title', 'outer']), title: node('title', 'text'), outer: node('outer', 'group', ['box', 'card', 'inner']),
    box: node('box', 'shape'), card: node('card', 'frame', ['label']), label: node('label', 'text'), inner: node('inner', 'group', ['dot']), dot: node('dot', 'shape'),
  },
} as unknown as Doc)

test('a click on something in a group means the outermost group', () => {
  assert.deepEqual(['title', 'box', 'label', 'dot', 'page'].map((id) => meant(tree, id, null)), ['title', 'outer', 'outer', 'outer', 'page'])
  assert.equal(meant(tree, 'dot', 'outer'), 'outer')
  assert.equal(meant(tree, null, 'outer'), null)
})
test('next to a layer that was reached in a group, a click means the others in it', () => {
  assert.deepEqual(['box', 'label', 'dot'].map((id) => meant(tree, id, 'box')), ['box', 'label', 'inner'])
  assert.equal(meant(tree, 'dot', 'dot'), 'dot')
  assert.equal(meant(tree, 'dot', 'title'), 'outer')
})
test('a double-click goes one level in', () => {
  assert.deepEqual(['box', 'label', 'dot'].map((id) => meant(tree, id, 'outer', true)), ['box', 'label', 'inner'])
  assert.equal(meant(tree, 'dot', 'inner', true), 'dot')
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
