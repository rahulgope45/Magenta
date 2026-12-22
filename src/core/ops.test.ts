import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyOps, Ops } from './ops.ts'
import { emptyDoc } from './schema.ts'

const run = (doc: ReturnType<typeof emptyDoc>, ops: unknown[]) => applyOps(doc, Ops.parse(ops))
const card = () => run(emptyDoc(), [
  { op: 'set_token', name: 'brand', value: '#D6006C' },
  { op: 'create', node: { id: 'card', name: 'Card', type: 'frame', layout: 'column', fill: '$brand' } },
  { op: 'create', parent: 'card', node: { id: 'title', name: 'Title', type: 'text', text: 'Hello' } },
])

test('builds a nested design in one batch and fills defaults', () => {
  const doc = card()
  assert.deepEqual(doc.roots, ['card'])
  assert.deepEqual(doc.nodes.card?.type === 'frame' && doc.nodes.card.children, ['title'])
  assert.equal(doc.nodes.title?.w, 'hug')
})
test('a failing batch changes nothing', () => {
  const doc = card(), before = structuredClone(doc)
  assert.throws(() => run(doc, [{ op: 'delete', id: 'title' }, { op: 'delete', id: 'nope' }]), /Operation 1 \(delete\): No node "nope"/)
  assert.deepEqual(doc, before)
})
test('rejects unknown properties instead of ignoring them', () => {
  assert.throws(() => run(card(), [{ op: 'update', id: 'title', props: { fontsize: 20 } }]), /fontsize/)
  assert.throws(() => run(emptyDoc(), [{ op: 'create', node: { id: 'a', name: 'A', type: 'frame', colour: 'red' } }]), /colour/)
})
test('rejects missing, mistyped and still-used tokens', () => {
  assert.throws(() => run(card(), [{ op: 'update', id: 'card', props: { fill: '$nope' } }]), /missing token \$nope/)
  assert.throws(() => run(card(), [{ op: 'update', id: 'card', props: { gap: '$brand' } }]), /needs a number/)
  assert.throws(() => run(card(), [{ op: 'set_token', name: 'brand', value: null }]), /missing token \$brand/)
})
test('delete removes the whole subtree', () => {
  const doc = run(card(), [{ op: 'delete', id: 'card' }])
  assert.deepEqual([doc.roots, doc.nodes], [[], {}])
})
test('move cannot create a cycle or use a non-frame parent', () => {
  const doc = run(card(), [{ op: 'create', parent: 'card', node: { id: 'inner', name: 'Inner', type: 'frame' } }])
  assert.throws(() => run(doc, [{ op: 'move', id: 'card', parent: 'inner' }]), /inside itself/)
  assert.throws(() => run(doc, [{ op: 'move', id: 'inner', parent: 'title' }]), /only frames/)
  assert.deepEqual(run(doc, [{ op: 'move', id: 'inner', parent: null, index: 0 }]).roots, ['inner', 'card'])
})
test('null clears an optional property', () => {
  const node = run(card(), [{ op: 'update', id: 'card', props: { fill: null } }]).nodes.card
  assert.equal(node?.type === 'frame' && node.fill, undefined)
})
