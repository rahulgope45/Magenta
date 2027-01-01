import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import { address, adjusted, canBeClear, cut, fit, hole, isSame, laid, onPhoto, panned, photoOps, sheet, traced, type Spot, zoomed } from './picture.ts'
import { grow } from './tree.ts'
import type { Node } from './node.ts'

test('the address of a picture holds any name it can have', () => {
  assert.equal(address('beach.jpg'), 'picture://localhost/beach.jpg')
  assert.equal(address('50% off? #1 café.png'), 'picture://localhost/50%25%20off%3F%20%231%20caf%C3%A9.png')
})

const node = (id: string, children: string[] = []) => ({ id, name: id, type: 'frame', children }) as unknown as Node
const tree = (...nodes: Node[]) => grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: [nodes[0]!.id] }], nodes: Object.fromEntries(nodes.map((n) => [n.id, n])) } as Doc)
const page = tree(node('page', ['photo', 'photo-3']), node('photo'), node('photo-3'))
const beach = { file: 'My beach.jpg', w: 2000, h: 1000 }

test('an address asks for nothing that Rust would refuse, such as what is being typed', () => {
  const whole = { file: 'a.jpg', x: 0.5, y: 0.5, zoom: 1, brightness: 1, contrast: 1, grayscale: 0 }
  // A new photo has only a name until Rust has filled in the rest.
  assert.equal(adjusted({ file: 'a.jpg' } as typeof whole), 'picture://localhost/a.jpg')
  assert.equal(adjusted({ ...whole, brightness: 5, contrast: -1, grayscale: 2 }), 'picture://localhost/a.jpg')
  assert.equal(adjusted({ ...whole, brightness: 'bright' as unknown as number, contrast: NaN, grayscale: 1 }), 'picture://localhost/a.jpg?grayscale=1')
  assert.equal(adjusted({ ...whole, brightness: 4, contrast: 0 }), 'picture://localhost/a.jpg?brightness=4&contrast=0')
})
test('cropping changes the part that shows, and keeps what someone else changed meanwhile', () => {
  const saved = { file: 'a.jpg', x: 0.5, y: 0.5, zoom: 1, brightness: 1.2, contrast: 1, grayscale: 1 }
  assert.deepEqual(cut(saved, { ...saved, x: 0, y: 1, zoom: 2, brightness: 1, grayscale: 0 }), { ...saved, x: 0, y: 1, zoom: 2 })
})

test('a photo keeps its shape and is no larger than there is room for', () => {
  assert.deepEqual(fit({ w: 2000, h: 1000 }, { w: 800, h: 800 }), { w: 800, h: 400 })
  assert.deepEqual(fit({ w: 1000, h: 2000 }, { w: 300, h: 500 }), { w: 250, h: 500 })
  assert.deepEqual(fit({ w: 40, h: 30 }, { w: 800, h: 800 }), { w: 40, h: 30 })
  assert.deepEqual(fit({ w: 2000, h: 1 }, { w: 800, h: 800 }), { w: 800, h: 1 })
})
test('a photo in a frame only changes what that frame shows', () => {
  assert.deepEqual(photoOps(page, { into: 'photo', box: { w: 90, h: 90 } }, [beach]), { id: 'photo', ops: [{ op: 'update', id: 'photo', props: { picture: { file: 'My beach.jpg' } } }] })
})
test('an empty frame that is as large as what is in it gets a size, or nobody would see the photo', () => {
  const props = (w: number | null, h: number | null) => (photoOps(page, { into: 'photo', box: { w, h } }, [beach]).ops[0] as { props: object }).props
  const picture = { file: 'My beach.jpg' }
  assert.deepEqual(props(null, null), { picture, w: 800, h: 400 })
  assert.deepEqual(props(300, null), { picture, h: 150 })
  assert.deepEqual(props(null, 300), { picture, w: 600 })
})
test('a frame that grows with what is in it is no limit for a new photo', () => {
  const size = (spot: object) => { const { w, h, x } = (photoOps(page, { parent: 'page', x: 10, y: 10, ...spot } as Spot, [beach]).ops[0] as { node: { w: number; h: number; x?: number } }).node; return [w, h, x] }
  assert.deepEqual(size({ index: 0, room: { w: null, h: 40 } }), [800, 400, undefined])
  assert.deepEqual(size({ room: { w: null, h: null } }), [800, 400, -390])
  assert.deepEqual(size({ room: { w: null, h: 200 } }), [400, 200, -190])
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
  assert.deepEqual(ops.map((op) => op.op === 'create' && op.node.type === 'frame' && [op.index, op.node.id, 'x' in op.node, op.node.w, op.node.h]), [[1, 'photo-2', false, 300, 150], [2, 'photo-4', false, 300, 150]])
})
test('photos that are dropped together do not hide each other', () => {
  const { ops, id } = photoOps(page, { parent: null, x: 0, y: 0, room: null }, [beach, beach])
  assert.deepEqual(ops.map((op) => op.op === 'create' && [op.node.x, op.node.y]), [[-400, -200], [-376, -176]])
  assert.equal(id, 'photo-4')
})

const wide = { w: 2000, h: 1000 }, square = { w: 400, h: 400 }, whole = { file: 'a.jpg', x: 0.5, y: 0.5, zoom: 1, brightness: 1, contrast: 1, grayscale: 0 }
test('a photo follows the pointer, up to its own edges', () => {
  // At 800 x 400, there are 400 px that do not fit.
  assert.deepEqual(panned(whole, wide, square, { x: 100, y: 50 }), { ...whole, x: 0.25 })
  assert.equal(panned(whole, wide, square, { x: 900, y: 0 }).x, 0)
  assert.equal(panned(whole, wide, square, { x: -900, y: 0 }).x, 1)
  // At twice that size, 1200 px across and 400 px down.
  assert.deepEqual(panned({ ...whole, zoom: 2 }, wide, square, { x: 120, y: -40 }), { ...whole, zoom: 2, x: 0.4, y: 0.6 })
})
test('zooming keeps what is under the pointer where it is', () => {
  const seen = (p: typeof whole, at: number) => (at + p.x * (800 * p.zoom - 400)) / (800 * p.zoom)
  const near = zoomed(whole, wide, square, { x: 100, y: 300 }, 2)
  assert.equal(near.zoom, 2)
  assert.ok(Math.abs(seen(near, 100) - seen(whole, 100)) < 0.001)
  assert.equal(zoomed(near, wide, square, { x: 100, y: 300 }, 1).zoom, 1)
})
test('zooming stays between all of the photo and ten times that', () => {
  const at = { x: 0, y: 0 }
  assert.equal(zoomed(whole, wide, square, at, 0.2).zoom, 1)
  assert.equal(zoomed(whole, wide, square, at, 50).zoom, 10)
  const back = zoomed({ ...whole, y: 0.9, zoom: 2 }, wide, square, at, 1)
  assert.ok(back.x >= 0 && back.x <= 1 && back.y >= 0 && back.y <= 1)
})
test('a photo that was chosen is called what its file was, though it is kept under another name', () => {
  const { ops } = photoOps(page, { parent: null, x: 0, y: 0, room: null }, [{ ...beach, file: 'image-3.jpg', name: 'Our dog.JPG' }])
  assert.deepEqual(ops.map((op) => op.op === 'create' && op.node.name), ['Our dog'])
  const hidden = photoOps(page, { parent: null, x: 0, y: 0, room: null }, [{ ...beach, file: 'image-3.jpg', name: '.png' }])
  assert.deepEqual(hidden.ops.map((op) => op.op === 'create' && op.node.name), ['image-3'])
})
test('the address of a changed photo has only what is changed', () => {
  assert.equal(adjusted(whole), 'picture://localhost/a.jpg')
  assert.equal(adjusted({ ...whole, grayscale: 1 }), 'picture://localhost/a.jpg?grayscale=1')
  assert.equal(adjusted({ ...whole, brightness: 0, contrast: 1.2, grayscale: 0.5 }), 'picture://localhost/a.jpg?brightness=0&contrast=1.2&grayscale=0.5')
})

test('the whole photo lies around the part that shows', () => {
  // Twice as wide as the frame, and moved to its right end.
  assert.deepEqual(sheet({ ...whole, x: 1 }, wide, square), { x: -400, y: 0, w: 800, h: 400 })
  assert.deepEqual(sheet({ ...whole, x: 0.5, y: 1, zoom: 2 }, wide, square), { x: -600, y: -400, w: 1600, h: 800 })
})
test('what is in front stays on the same part of the photo', () => {
  const front = { path: 'M0 0h1v1z', viewBox: [0, 0, 100, 50] as [number, number, number, number] }
  assert.equal(laid(front, sheet({ ...whole, x: 1 }, wide, square)), 'translate(-400 0) scale(8 8) translate(0 0)')
  // Of another shape than the photo: it is stretched to it.
  assert.equal(laid({ ...front, viewBox: [10, 0, 1, 1] }, sheet(whole, wide, square)), 'translate(-200 0) scale(800 400) translate(-10 0)')
})
test('what is drawn around on the frame is an outline on the photo', () => {
  const box = [[0, 0], [100, 0], [200, 0], [200, 100], [200, 200], [100, 200], [0, 200], [0, 100]].map(([x, y]) => ({ x: x!, y: y! }))
  const front = traced({ ...whole, x: 1 }, wide, square, box)!
  assert.deepEqual(front.viewBox, [0, 0, 2000, 1000])
  // It starts 400 px into a photo that is shown at 0.4 of its size.
  assert.match(front.path, /^M1000 0C.*Z$/)
  const numbers = front.path.match(/-?[\d.]+/g)!.map(Number), across = numbers.filter((_, i) => i % 2 === 0), down = numbers.filter((_, i) => i % 2)
  assert.ok(Math.min(...across) > 950 && Math.max(...across) < 1550 && Math.max(...down) < 550, front.path)
  assert.equal(traced(whole, wide, square, [{ x: 0, y: 0 }, { x: 3, y: 1 }]), null)
  assert.equal(traced(whole, wide, square, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }]), null)
})
test('an outline is as careful as the hand was, however large the canvas is shown', () => {
  const size = { w: 1000, h: 1000 }, ring = (r: (angle: number) => number) => Array.from({ length: 400 }, (_, i) => { const angle = i / 200 * Math.PI; return { x: 200 + r(angle) * Math.cos(angle), y: 200 + r(angle) * Math.sin(angle) } })
  const numbers = (path: string) => path.match(/-?[\d.]+/g)!.length
  // 30 pixels of the screen are fewer than 4 of the frame then.
  const small = ring(() => 1.9)
  assert.equal(traced(whole, size, size, small), null)
  assert.ok(traced(whole, size, size, small, 8))
  // Twelve waves, 6 pixels of the screen from top to bottom.
  const hair = ring((angle) => 20 + 0.4 * Math.sin(12 * angle))
  const far = (path: string) => { const all = path.replace('Z', '').split('C').slice(1).map((curve) => curve.split(' ').slice(-2).map((n) => Number(n) - 200)).map(([x, y]) => Math.hypot(x!, y!)); return Math.max(...all) - Math.min(...all) }
  assert.ok(far(traced(whole, size, size, hair, 8)!.path) > 0.6, 'the waves are kept')
  // From far away, the steps of the mouse are no detail.
  const steps = ring((angle) => 200 + (Math.round(angle * 100) % 2) * 2)
  assert.ok(numbers(traced(whole, size, size, steps, 0.2)!.path) < numbers(traced(whole, size, size, steps)!.path) / 2)
})
test('only a photo of a kind that can be seen through is looked at for that', () => {
  const front = { path: 'M1 1h2v2z', viewBox: [0, 0, 20, 10] as [number, number, number, number] }
  assert.deepEqual(['a.png', 'a.webp', 'a.jpg'].map((file) => canBeClear({ ...whole, file, front })), [true, true, false])
  assert.equal(canBeClear({ ...whole, file: 'a.png' }), false)
})
test('the hole under what is in front is the same part, a pixel smaller', () => {
  const svg = hole('M1 1h2v2z', 'scale(5 5)', { w: 100, h: 50 })
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="100" height="50" /)
  assert.ok(hole('M1 1h2v2z', 'scale(5 5)', { w: 100, h: 50 }, 4).includes('translate(4 -4)'))
  // Where all four lie over each other. Each is filled as the part in front is, also where its line crosses itself.
  assert.deepEqual([...svg.matchAll(/<path d="M1 1h2v2z" transform="(translate\(\S+ \S+\)) scale\(5 5\)"/g)].map(([, by]) => by), ['translate(1 -1)', 'translate(-1 1)', 'translate(1 1)', 'translate(-1 -1)'])
  assert.ok(!svg.includes('evenodd'))
})
test('what is no path ends the outline, as it does in a browser, and breaks nothing else', () => {
  assert.ok(hole('M0 0h1"/><script>', 'scale(1)', { w: 1, h: 1 }).includes('d="M0 0h1"'))
  assert.ok(hole('M0 0\u0001h1', 'scale(1)', { w: 1, h: 1 }).includes('d="M0 0"'))
})
test('an outline only fits the photo that it was drawn on', () => {
  const at = { x: 0, y: 0, w: 400, h: 400, angle: 0 }, before = { id: 'p', picture: whole, at }
  assert.ok(isSame(before, { id: 'p', picture: { ...whole }, at: { ...at } }))
  // Its light says nothing about where things are in it.
  assert.ok(isSame(before, { ...before, picture: { ...whole, brightness: 1.2, front: { path: 'M0 0', viewBox: [0, 0, 1, 1] } } }))
  for (const now of [{ ...before, id: 'q' }, { ...before, picture: { ...whole, file: 'b.jpg' } }, { ...before, picture: { ...whole, x: 0.6 } }, { ...before, picture: { ...whole, zoom: 2 } }, { ...before, at: { ...at, y: 30 } }, { ...before, at: { ...at, angle: 5 } }, null]) assert.ok(!isSame(before, now), JSON.stringify(now))
})
test('a point of the frame is found again in the outline', () => {
  const front = { path: 'M0 0h1v1z', viewBox: [10, 0, 100, 50] as [number, number, number, number] }
  // The photo is 800 pixels wide here, and starts 400 to the left.
  assert.deepEqual(onPhoto({ ...whole, x: 1, front }, wide, square, { x: 0, y: 0 }), { x: 60, y: 0 })
  assert.deepEqual(onPhoto({ ...whole, x: 1, front }, wide, square, { x: 400, y: 200 }), { x: 110, y: 25 })
})
