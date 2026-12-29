import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kept, placed, type Saved } from './node.ts'

const tokens = { margin: 48, ink: '#111111' }
const line = { id: 'l', name: 'l', type: 'line', x: '$margin', y: '$margin', w: 100, rotation: 0 } as unknown as Saved

test('a line whose end is dragged keeps the tokens of what stays the same', () => {
  // All of its place is worked out anew, whatever changed.
  assert.deepEqual(kept(tokens, line, { x: 48, y: 48, w: 120, rotation: 0 }), { w: 120, rotation: 0 })
  assert.deepEqual(kept(tokens, line, { x: 40, y: 48, w: 100 }), { x: 40, w: 100 })
})
test('a token that holds no number does not break what is drawn', () => {
  assert.deepEqual([placed(tokens, { ...line, x: '$ink', y: '$gone' } as Saved)].map(({ x, y }) => [x, y]), [[0, 0]])
})
