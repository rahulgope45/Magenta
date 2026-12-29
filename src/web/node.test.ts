import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isVeil, kept, placed, type Node, type Saved } from './node.ts'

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
test('an empty frame with only grain only lays grain over what is behind it', () => {
  const veil = { id: 'v', name: 'v', type: 'frame', grain: 0.2, glass: 0, shadows: [], children: [] }, is = (more: object) => isVeil({ ...veil, ...more } as unknown as Node)
  assert.ok(is({}))
  assert.ok(!is({ grain: 0 }), 'an empty box')
  for (const more of [{ fill: '#ffffff' }, { stroke: '#ffffff' }, { picture: { file: 'a.jpg' } }, { glass: 10 }, { shadows: [{}] }, { children: ['a'] }, { type: 'shape' }]) assert.ok(!is(more), JSON.stringify(more))
})
