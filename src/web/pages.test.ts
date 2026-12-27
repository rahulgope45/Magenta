import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Op } from './generated/Op.ts'
import { newPage, onPage, reordered } from './pages.ts'

const pages = [{ id: 'page-1', name: 'Home' }, { id: 'page-2', name: 'Page 3' }, { id: 'cart', name: 'Cart' }]

test('a new page gets the next number that no id and no name has', () => {
  const free = (...taken: string[]) => newPage(pages, new Set([...pages.map(({ id }) => id), ...taken]))
  assert.deepEqual(free(), { id: 'page-4', name: 'Page 4' })
  assert.deepEqual(free('page-4'), { id: 'page-5', name: 'Page 5' })
  assert.deepEqual(newPage([{ id: 'page-1', name: 'Page 1' }], new Set(['page-1'])), { id: 'page-2', name: 'Page 2' })
})
test('what goes to the top level goes to the page that is seen', () => {
  const ops = [{ op: 'move', id: 'a', parent: null }, { op: 'move', id: 'b', parent: 'card' }, { op: 'delete', id: 'c' }, { op: 'create', node: { id: 'd' } }] as unknown as Op[]
  assert.deepEqual(onPage(ops, 'cart').map((op) => ('parent' in op ? op.parent : undefined)), ['cart', 'card', undefined, 'cart'])
})
test('a page that is dragged past others takes that place in the list', () => {
  const rows = [0, 26, 52].map((y) => ({ x: 0, y, w: 200, h: 26 }))
  assert.deepEqual(reordered(rows, 0, 45), { index: 1, line: 52 })
  assert.deepEqual(reordered(rows, 0, 90), { index: 2, line: 78 })
  assert.deepEqual(reordered(rows, 2, -5), { index: 0, line: 0 })
  // Where it is already.
  for (const y of [5, 30]) assert.equal(reordered(rows, 0, y), null)
})
