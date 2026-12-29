import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import { isRulerKey, screenAround, ticks } from './ruler.ts'
import { grow } from './tree.ts'
import { LARGEST, SMALLEST } from './zoom.ts'

const labels = (...of: Parameters<typeof ticks>) => ticks(...of).flatMap(({ at, value }) => (value === null ? [] : [[value, at]]))

test('the numbers are where they are on the canvas, also left of zero', () => {
  assert.deepEqual(labels(130, 1, 400), [[-100, 30], [0, 130], [100, 230], [200, 330]])
  assert.deepEqual(labels(-1000, 1, 150), [[1000, 0], [1100, 100]])
})
test('zooming in gives finer numbers and zooming out rounder ones', () => {
  const step = (zoom: number) => { const [a, b] = labels(0, zoom, 1000); return b![0]! - a![0]! }
  assert.deepEqual([SMALLEST, 0.25, 0.5, 1, 2, 4, 8, LARGEST].map(step), [2000, 500, 200, 100, 50, 20, 10, 2])
})
test('at every size the numbers have room, and the lines between them are whole pixels of the design', () => {
  for (let zoom = SMALLEST; zoom <= LARGEST; zoom *= 1.07) {
    const all = ticks(17, zoom, 1400), numbers = all.filter(({ value }) => value !== null)
    assert.ok(numbers.length >= 2 && all.length < 300, `${zoom}`)
    assert.ok(numbers[1]!.at - numbers[0]!.at >= 60, `${zoom}`)
    const part = (all[1]!.at - all[0]!.at) / zoom
    assert.ok(all[1]!.at - all[0]!.at >= 5 && Math.abs(part - Math.round(part)) < 1e-6, `${zoom}: ${part}`)
  }
})
test('it counts from the screen that the selected layers are in', () => {
  const node = (id: string, type: string, children?: string[]) => [id, { id, name: id, type, x: 0, y: 0, rotation: 0, ...(children && { children }) }]
  const nodes = [node('one', 'frame', ['row']), node('row', 'frame', ['a', 'b']), node('a', 'shape'), node('b', 'shape'), node('two', 'frame', ['c']), node('c', 'shape'), node('group', 'group', ['d']), node('d', 'shape')]
  const tree = grow({ version: 14, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'p', name: 'P', roots: ['one', 'two', 'group'] }], nodes: Object.fromEntries(nodes) } as unknown as Doc)
  assert.equal(screenAround(tree, ['a']), 'one')
  assert.equal(screenAround(tree, ['a', 'row']), 'one')
  assert.equal(screenAround(tree, ['a', 'c']), null, 'in two screens')
  assert.equal(screenAround(tree, ['one']), null, 'a screen itself is somewhere on the canvas')
  assert.equal(screenAround(tree, ['d']), null, 'a group is no screen')
  tree.branches.get('two')!.node.rotation = 5
  assert.equal(screenAround(tree, ['c']), null, 'a turned one is not level')
  assert.equal(screenAround(tree, ['gone']), null)
  assert.equal(screenAround(tree, []), null)
})
test('Shift+R goes by the letter, wherever the keyboard has it', () => {
  const key = (key: string, more: object = {}) => isRulerKey({ key, shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, ...more })
  assert.ok(key('R'))
  assert.ok(key('r'), 'with Caps Lock')
  assert.ok(!key('P', { code: 'KeyR' }), 'where Dvorak has another letter')
  assert.ok(!key('r', { shiftKey: false }))
  assert.ok(!key('R', { ctrlKey: true }) && !key('R', { metaKey: true }) && !key('R', { altKey: true }))
})
