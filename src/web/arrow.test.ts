import assert from 'node:assert/strict'
import { test } from 'node:test'
import { head, silhouette } from './arrow.ts'

const points = (css: string | undefined) => css!.slice('polygon('.length, -1).split(/, (?![^(]*\))/)

test('a line without arrows is all of its box', () => {
  assert.equal(silhouette(4, false, false), undefined)
})
test('an arrow is one shape, so that nothing of it is painted twice', () => {
  assert.deepEqual(points(silhouette(4, false, true)), [
    '0px calc(50% - 2px)', 'calc(100% - min(18px, 100%)) calc(50% - 2px)', 'calc(100% - min(18px, 100%)) 0px', '100% 50%',
    'calc(100% - min(18px, 100%)) 100%', 'calc(100% - min(18px, 100%)) calc(50% + 2px)', '0px calc(50% + 2px)',
  ])
})
test('two heads share a short line', () => {
  const both = points(silhouette(4, true, true))
  assert.equal(both.length, 10)
  assert.deepEqual(both.slice(0, 2), ['0px 50%', 'min(18px, 50%) 0px'])
})
test('a head is wider than its line, however thick that is', () => {
  for (const thick of [0, 1, 10, 80]) assert.ok(head(thick).h > thick)
})
