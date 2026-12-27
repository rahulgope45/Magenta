import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beside, called, draw, freeId, next, READY, rect, toolFor, words } from './draw.ts'

const at = (x: number, y: number) => ({ x, y })

test('a box is drawn in any direction, in whole pixels', () => {
  assert.deepEqual(rect(at(10.4, 20), at(60, 50.6)), { x: 10, y: 20, w: 50, h: 31 })
  assert.deepEqual(rect(at(60, 50), at(10, 20)), { x: 10, y: 20, w: 50, h: 30 })
  assert.deepEqual(rect(at(5, 5), at(5, 90)), { x: 5, y: 5, w: 1, h: 85 })
})
test('Shift keeps it square, as large as the longer side, from the corner where it began', () => {
  assert.deepEqual(rect(at(100, 100), at(160, 120), true), { x: 100, y: 100, w: 60, h: 60 })
  assert.deepEqual(rect(at(100, 100), at(40, 120), true), { x: 40, y: 100, w: 60, h: 60 })
  assert.deepEqual(rect(at(100, 100), at(90, 20), true), { x: 20, y: 20, w: 80, h: 80 })
})
test('a frame and a shape are as large as the drag', () => {
  const frame = draw('frame', 'frame-2', at(0, 0), at(300, 200), false), ellipse = draw('ellipse', 'ellipse', at(0, 0), at(30, 20), true)
  assert.deepEqual([frame.type, frame.name, frame.x, frame.y, frame.w, 'h' in frame && frame.h], ['frame', 'Frame 2', 0, 0, 300, 200])
  assert.deepEqual([ellipse.type, 'kind' in ellipse && ellipse.kind, ellipse.w, 'h' in ellipse && ellipse.h], ['shape', 'ellipse', 30, 30])
})
test('an arrow points to where the drag ended, and a line does not', () => {
  const arrow = draw('arrow', 'arrow', at(50, 50), at(50, 150), false), line = draw('line', 'line', at(0, 0), at(100, 8), true)
  assert.deepEqual(arrow.type === 'line' && [arrow.name, arrow.w, arrow.rotation, arrow.start, arrow.end], ['Arrow', 100, 90, 'none', 'arrow'])
  assert.deepEqual(line.type === 'line' && [line.w, line.rotation, line.end], [100, 0, 'none'])
})
test('in a row or column a line lies flat, because turning it takes no room there', () => {
  const line = (x: number, y: number) => { const made = draw('arrow', 'arrow', at(0, 0), at(x, y), false, true); return made.type === 'line' && [made.w, made.rotation] }
  assert.deepEqual([line(0, 200), line(30, 40), line(-30, 40)], [[200, 0], [50, 0], [50, 180]])
})
test('a click instead of a drag gives something of a usual size', () => {
  const shape = draw('rectangle', 'rectangle', at(10, 10), null, false), line = draw('line', 'line', at(10, 10), null, false)
  assert.deepEqual([shape.x, shape.y, shape.w, 'h' in shape && shape.h], [10, 10, 100, 100])
  assert.deepEqual([line.x, line.w, line.rotation], [10, 100, 0])
})
test('a new layer gets a name that no other one has', () => {
  assert.equal(freeId(new Set(), 'frame'), 'frame')
  assert.equal(freeId(new Set(['frame', 'frame-2', 'frame-4']), 'frame'), 'frame-3')
  assert.deepEqual(['rectangle', 'rectangle-12', 'square-post-2'].map(called), ['Rectangle', 'Rectangle 12', 'Square post 2'])
})
test('a text is called by its first words', () => {
  assert.equal(words('  Buy now\nand save'), 'Buy now')
  assert.equal(words('A very long headline that goes on and on without an end'), 'A very long headline that goes…')
  assert.equal(words('\n \n'), 'Text')
  // Half an emoji is no text, and could not be saved.
  assert.equal(words(`a${'😀'.repeat(40)}`), `a${'😀'.repeat(29)}…`)
})
test('a ready page lands beside the others, level with the last one', () => {
  assert.deepEqual(beside([]), { x: 0, y: 0 })
  assert.deepEqual(beside([{ x: 0, y: 0, w: 390, h: 844 }, { x: 500, y: 40.2, w: 100.5, h: 10 }, { x: -900, y: 5, w: 10, h: 10 }]), { x: 681, y: 40 })
  assert.deepEqual(READY.map(({ name }) => name), ['Phone', 'Tablet', 'Laptop', 'Desktop', 'Square post'])
})
test('each tool has a key, also with Caps Lock, and commands are left alone', () => {
  const key = (key: string, more: object = {}) => toolFor({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...more })
  assert.deepEqual([...'vfrolapbti'].map((k) => key(k)), ['select', 'frame', 'rectangle', 'ellipse', 'line', 'arrow', 'pencil', 'brush', 'text', 'image'])
  assert.equal(key('R'), 'rectangle')
  assert.deepEqual([key('x'), key('Enter'), key('a', { ctrlKey: true }), key('v', { metaKey: true }), key('i', { repeat: true }), key('constructor')], [null, null, null, null, null, null])
})
test('another frame is called after the one it is made from', () => {
  const taken = new Set(['phone', 'phone-2', 'frame'])
  assert.deepEqual(next(taken, 'Phone 2'), { id: 'phone-3', name: 'Phone 3' })
  assert.deepEqual(next(taken, 'Phone'), { id: 'phone-3', name: 'Phone 3' })
  assert.deepEqual(next(taken, 'Square post'), { id: 'square-post', name: 'Square post' })
  // An id has plain letters only, and not more than 64 of them.
  assert.deepEqual(next(taken, 'Über uns!'), { id: 'ber-uns', name: 'Über uns!' })
  assert.deepEqual(next(taken, '日本'), { id: 'frame-2', name: '日本 2' })
  assert.ok(next(taken, 'a'.repeat(200)).id.length < 60)
})
