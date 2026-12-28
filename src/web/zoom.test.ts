import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitting, LARGEST, next, SMALLEST, zoomFor, zoomedTo } from './zoom.ts'

const key = (over: object) => ({ key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...over })

test('the keys for zooming', () => {
  assert.equal(zoomFor(key({ key: '+', ctrlKey: true })), 'in')
  assert.equal(zoomFor(key({ key: '=', ctrlKey: true })), 'in', 'the same key without Shift')
  assert.equal(zoomFor(key({ key: '-', ctrlKey: true })), 'out')
  assert.equal(zoomFor(key({ key: '_', ctrlKey: true, shiftKey: true })), 'out')
  assert.equal(zoomFor(key({ key: '0', ctrlKey: true })), 'full')
  assert.equal(zoomFor(key({ key: 'à', code: 'Digit0', ctrlKey: true })), 'full', 'on a French keyboard')
  assert.equal(zoomFor(key({ key: '!', code: 'Digit1', shiftKey: true })), 'all')
  assert.equal(zoomFor(key({ key: '"', code: 'Digit2', shiftKey: true })), 'selection')
})
test('other keys are not for zooming', () => {
  for (const other of [{ key: '+' }, { key: '0' }, { key: '1', code: 'Digit1' }, { key: '!', code: 'Digit1', shiftKey: true, ctrlKey: true }, { key: '+', ctrlKey: true, altKey: true }]) assert.equal(zoomFor(key(other)), null)
})
test('each press goes to the next round number', () => {
  assert.equal(next(1, 'in'), 2)
  assert.equal(next(1, 'out'), 0.5)
  assert.equal(next(1.3, 'in'), 2)
  assert.equal(next(1.3, 'out'), 1)
  assert.equal(next(0.999999, 'in'), 2, 'as good as 100%')
  assert.equal(next(LARGEST, 'in'), LARGEST)
  assert.equal(next(SMALLEST, 'out'), SMALLEST)
  assert.equal(next(0.0625, 'out'), SMALLEST)
})
test('zooming leaves one point where it is', () => {
  const view = { x: 48, y: -20, zoom: 0.5 }, at = { x: 300, y: 200 }, there = zoomedTo(view, 2, at)
  assert.equal(there.zoom, 2)
  assert.deepEqual([(at.x - there.x) / 2, (at.y - there.y) / 2], [(at.x - view.x) / 0.5, (at.y - view.y) / 0.5])
  assert.equal(zoomedTo(view, 1000, at).zoom, LARGEST)
  assert.equal(zoomedTo(view, 0, at).zoom, SMALLEST)
})
test('what is shown is in the middle, with room around it and for the tools', () => {
  const canvas = { w: 1080, h: 740 }
  // 1000 by 600 are free, from 40 on.
  assert.deepEqual(fitting([{ x: 100, y: 100, w: 2000, h: 600 }], canvas), { zoom: 0.5, x: 540 - 550, y: 340 - 200 })
  assert.deepEqual(fitting([{ x: 0, y: 0, w: 100, h: 100 }, { x: 400, y: 0, w: 100, h: 300 }], canvas)!.zoom, 2)
  assert.equal(fitting([{ x: 0, y: 0, w: 2, h: 2 }], canvas)!.zoom, 8, 'not further for something tiny')
  assert.equal(fitting([{ x: 0, y: 0, w: 1e6, h: 1 }], canvas)!.zoom, SMALLEST)
  assert.equal(fitting([], canvas), null)
})
