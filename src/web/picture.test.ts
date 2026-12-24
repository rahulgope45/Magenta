import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import type { Node } from './generated/Node.ts'
import { address, fit, photoOps } from './picture.ts'
import { grow } from './tree.ts'

test('the address of a picture holds any name it can have', () => {
  assert.equal(address('beach.jpg'), 'picture://localhost/beach.jpg')
  assert.equal(address('50% off? #1 café.png'), 'picture://localhost/50%25%20off%3F%20%231%20caf%C3%A9.png')
})

const node = (id: string, children: string[] = []) => ({ id, name: id, type: 'frame', children }) as unknown as Node
const tree = (...nodes: Node[]) => grow({ version: 5, name: 'T', tokens: {}, textStyles: {}, roots: [nodes[0]!.id], nodes: Object.fromEntries(nodes.map((n) => [n.id, n])) } as Doc)
const page = tree(node('page', ['photo', 'photo-3']), node('photo'), node('photo-3'))
const beach = { file: 'My beach.jpg', w: 2000, h: 1000 }

test('a photo keeps its shape and is no larger than there is room for', () => {
  assert.deepEqual(fit({ w: 2000, h: 1000 }, { w: 800, h: 800 }), { w: 800, h: 400 })
  assert.deepEqual(fit({ w: 1000, h: 2000 }, { w: 300, h: 500 }), { w: 250, h: 500 })
  assert.deepEqual(fit({ w: 40, h: 30 }, { w: 800, h: 800 }), { w: 40, h: 30 })
  assert.deepEqual(fit({ w: 2000, h: 1 }, { w: 800, h: 800 }), { w: 800, h: 1 })
})
test('a photo in a frame only changes what that frame shows', () => {
  assert.deepEqual(photoOps(page, { into: 'photo' }, [beach]), { id: 'photo', ops: [{ op: 'update', id: 'photo', props: { picture: { file: 'My beach.jpg' } } }] })
})
test('a new photo has its middle where it was dropped, and stays inside the frame there', () => {
  const at = (x: number, y: number) => photoOps(page, { parent: 'page', x, y, room: { w: 600, h: 500 } }, [beach]).ops[0] as { node: { x: number; y: number } }
  assert.deepEqual(photoOps(page, { parent: 'page', x: 300, y: 200, room: { w: 600, h: 500 } }, [beach]), {
    id: 'photo-2',
    ops: [{ op: 'create', parent: 'page', node: { id: 'photo-2', name: 'My beach', type: 'frame', x: 0, y: 50, w: 600, h: 300, picture: { file: 'My beach.jpg' } } }],
  })
  assert.deepEqual([at(10, 10).node.y, at(10, 490).node.y], [0, 200])
})
test('on the empty canvas there are no edges to stay within', () => {
  const { ops } = photoOps(page, { parent: null, x: -500, y: 0, room: null }, [beach])
  assert.deepEqual(ops[0], { op: 'create', parent: null, node: { id: 'photo-2', name: 'My beach', type: 'frame', x: -900, y: -200, w: 800, h: 400, picture: { file: 'My beach.jpg' } } })
})
test('in a row or column a photo gets a place and no position', () => {
  const { ops } = photoOps(page, { parent: 'page', index: 1, room: { w: 300, h: 50 }, x: 0, y: 0 }, [beach, beach])
  assert.deepEqual(ops.map((op) => op.op === 'create' && [op.index, op.node.id, 'x' in op.node, op.node.w, op.node.h]), [[1, 'photo-2', false, 300, 150], [2, 'photo-4', false, 300, 150]])
})
test('photos that are dropped together do not hide each other', () => {
  const { ops, id } = photoOps(page, { parent: null, x: 0, y: 0, room: null }, [beach, beach])
  assert.deepEqual(ops.map((op) => op.op === 'create' && [op.node.x, op.node.y]), [[-400, -200], [-376, -176]])
  assert.equal(id, 'photo-4')
})
