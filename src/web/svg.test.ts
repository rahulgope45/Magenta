import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Doc } from './generated/Doc.ts'
import { svg, type Placed } from './svg.ts'
import { grow } from './tree.ts'
import { points } from './arrow.ts'

const EVERY = { x: 0, y: 0, w: 100, h: 50, opacity: 1, blur: 0, blend: 'normal', rotation: 0 }
const box = (id: string, more: object = {}) => ({ ...EVERY, id, name: id, type: 'shape', kind: 'rectangle', strokeWidth: 1, radius: 0, shadows: [], ...more })
const frame = (id: string, children: string[], more: object = {}) => ({ ...box(id, { type: 'frame', layout: 'none', clip: false, glass: 0, gap: 0, padding: 0, children }), ...more })
const text = (id: string, more: object = {}) => ({ ...EVERY, id, name: id, type: 'text', text: 'Hi', color: '#1A1A1A', font: 'Inter', size: 20, weight: 700, lineHeight: 1.4, letterSpacing: 0, italic: false, textAlign: 'left', direction: 'across', accents: [], ...more })
/** The drawing without the first line, which has its size. Places are those of the layers, unless others are given. */
const draw = (nodes: { id: string; x: number; y: number; w: unknown; h?: unknown; children?: string[]; [more: string]: unknown }[], places: Record<string, Partial<Placed>> = {}, photos = {}, tile = '') => {
  const inside = new Set(nodes.flatMap(({ children }) => children ?? []))
  const tree = grow({ version: 15, name: 'T', tokens: { brand: '#D6006C', thick: 4 }, textStyles: { title: { font: 'Lora', size: 40, weight: 600, lineHeight: 1.2, letterSpacing: 0.1, italic: true } }, pages: [{ id: 'canvas', name: 'Page 1', roots: nodes.filter(({ id }) => !inside.has(id)).map(({ id }) => id) }], nodes: Object.fromEntries(nodes.map((node) => [node.id, node])) } as unknown as Doc)
  const placed = Object.fromEntries(nodes.map(({ id, x, y, w, h }) => [id, { x, y, w: Number(w) || 0, h: Number(h) || 0, ...places[id] }]))
  return svg(tree, { x: -10, y: 5, w: 200, h: 100.5 }, placed, photos, tile).split('\n').slice(1, -2).map((line) => line.trim())
}

test('the file is as large as what is exported', () => {
  const file = svg(grow({ version: 15, name: 'T', tokens: {}, textStyles: {}, pages: [{ id: 'canvas', name: 'Page 1', roots: [] }], nodes: {} } as unknown as Doc), { x: -10, y: 5, w: 200, h: 100.5 }, {}, {})
  assert.equal(file, '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100.5" viewBox="-10 5 200 100.5">\n</svg>\n')
})
test('a shape is one element that can be edited, in its place', () => {
  assert.deepEqual(draw([box('a', { x: 10, y: 20.5, fill: '$brand', radius: 8, rotation: 30, opacity: 0.5 })]),
    ['<rect id="a" transform="translate(10 20.5) rotate(30 50 25)" opacity="0.5" width="100" height="50" rx="8" fill="#D6006C"/>'])
  assert.deepEqual(draw([box('a', { kind: 'ellipse', fill: '#0044FF80' })]), ['<ellipse id="a" cx="50" cy="25" rx="50" ry="25" fill="#0044FF" fill-opacity="0.502"/>'])
})
test('a stroke stays inside its layer, over the fill', () => {
  assert.deepEqual(draw([box('a', { fill: '#FFFFFF', stroke: '#000000', strokeWidth: '$thick', radius: 10 })]), [
    '<g id="a">', '<rect width="100" height="50" rx="10" fill="#FFFFFF"/>', '<rect x="2" y="2" width="96" height="46" rx="8" fill="none" stroke="#000000" stroke-width="4"/>', '</g>',
  ])
  // Thicker than the layer: nothing is left in the middle.
  assert.deepEqual(draw([box('a', { stroke: '#000000', strokeWidth: 30 })]), ['<rect id="a" width="100" height="50" fill="#000000"/>'])
})
test('what is in a frame is in a group, and cut off if the frame cuts', () => {
  assert.deepEqual(draw([frame('page', ['a'], { x: 5, clip: true, radius: 6 }), box('a', { x: 90, fill: '#000000' })]), [
    '<defs>', '<clipPath id="clip">', '<rect width="100" height="50" rx="6"/>', '</clipPath>', '</defs>',
    '<g id="page" transform="translate(5 0)" clip-path="url(#clip)">', '<rect id="a" transform="translate(90 0)" width="100" height="50" fill="#000000"/>', '</g>',
  ])
})
test('a gradient is as in the window, with its opacity', () => {
  const lines = draw([box('a', { fill: { type: 'linear', angle: 90, stops: [{ at: 0, color: '$brand' }, { at: 1, color: '#0044FF' }] } }), box('b', { fill: { type: 'radial', x: 0.5, y: 0.5, radius: 0.5, stops: [{ at: 0, color: '#FFFFFF' }, { at: 1, color: '#FFFFFF00' }] } })])
  assert.ok(lines.includes('<linearGradient id="paint" gradientUnits="userSpaceOnUse" x1="0" y1="25" x2="100" y2="25">'), lines.join('\n'))
  const points = draw([box('a', { fill: { type: 'linear', from: [0.1, 0], to: [0.5, 1.2], stops: [{ at: 0, color: '$brand' }, { at: 1, color: '#0044FF' }] } })])
  assert.ok(points.includes('<linearGradient id="paint" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="50" y2="60">'), points.join('\n'))
  assert.ok(lines.includes('<radialGradient id="paint-2" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(50 25) scale(50 25)">'))
  assert.ok(lines.includes('<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>'))
  assert.ok(lines.includes('<rect id="b" width="100" height="50" fill="url(#paint-2)"/>'))
})
test('a shadow lies under its layer, and is not seen through it', () => {
  const shadows = [{ x: 0, y: 4, blur: 16, spread: 2, color: '#00000080' }]
  const solid = draw([box('a', { fill: '#FFFFFF', shadows })]), at = solid.indexOf('<rect x="-2" y="2" width="104" height="54" fill="#000000" fill-opacity="0.502" filter="url(#blur)"/>')
  assert.ok(at > 0 && solid[at + 1] === '<rect width="100" height="50" fill="#FFFFFF"/>', solid.join('\n'))
  assert.ok(solid.includes('<feGaussianBlur stdDeviation="8"/>'))
  const clear = draw([box('a', { fill: '#FFFFFF80', shadows })])
  assert.ok(clear.some((line) => line.startsWith('<g clip-path="url(#clip)')) && clear.some((line) => line.includes('clip-rule="evenodd"')), clear.join('\n'))
})
test('blur, blending and a cut-out shape', () => {
  const lines = draw([frame('page', ['a', 'b'], {}), box('a', { fill: '#000000', blur: 5 }), frame('b', [], { fill: '#FFFFFF', blend: 'screen', blur: 3, clip: { path: 'M0 0h2v2z', viewBox: [0, 0, 2, 2] } })])
  assert.ok(lines.includes('<g id="page" style="isolation:isolate">'), lines.join('\n'))
  assert.ok(lines.includes('<rect id="a" filter="url(#blur)" width="100" height="50" fill="#000000"/>'))
  // Cut first, so that the edge is soft too.
  assert.ok(lines.includes('<path d="M0 0h2v2z" transform="scale(50 25)"/>'))
  const at = lines.indexOf('<g id="b" filter="url(#blur-2)" style="mix-blend-mode:screen">')
  assert.ok(at > 0 && lines[at + 1] === '<rect clip-path="url(#clip)" width="100" height="50" fill="#FFFFFF"/>', lines.join('\n'))
})
test('texts keep their lines, letters and accents', () => {
  const lines = draw([text('t', { style: undefined, text: 'Fish & chips\nnow', letterSpacing: -0.02 })], { t: { runs: [{ x: 0, y: 19, words: 'Fish & ' }, { x: 60, y: 19, words: 'chips', look: { color: '$brand', italic: true, weight: 400 } }, { x: 0, y: 47, words: 'now' }] } })
  assert.deepEqual(lines, [
    `<text id="t" font-family="'Inter', 'Inter Variable', system-ui, sans-serif" font-size="20" font-weight="700" letter-spacing="-0.4" fill="#1A1A1A" xml:space="preserve">`
    + '<tspan x="0" y="19">Fish &amp; </tspan><tspan x="60" y="19" font-weight="400" font-style="italic" fill="#D6006C">chips</tspan><tspan x="0" y="47">now</tspan></text>',
  ])
  const [styled] = draw([text('t', { style: 'title', font: undefined, size: undefined })], { t: { runs: [{ x: 0, y: 40, words: 'Hi' }] } })
  assert.match(styled!, /font-family="'Lora', 'Lora Variable', system-ui, sans-serif" font-size="40" font-weight="600" font-style="italic" letter-spacing="4"/)
})
test('letters that a file cannot hold are left out', () => {
  const [line] = draw([text('t')], { t: { runs: [{ x: 0, y: 19, words: 'a\u000bb\u0000c\ud83dd\ufffe 😀' }] } })
  assert.match(line!, />abcd 😀<\/tspan>/)
})
test('an icon is scaled into its box, in the middle', () => {
  const icon = { ...EVERY, id: 'i', name: 'i', type: 'vector', viewBox: [2, 0, 25, 25], path: 'M0 0h9', fill: '#000000', strokeWidth: 1, fillRule: 'evenodd' }
  assert.deepEqual(draw([icon]), ['<g id="i">', '<path transform="translate(25 0) scale(2) translate(-2 0)" d="M0 0h9" fill="#000000" fill-rule="evenodd"/>', '</g>'])
})
test('an icon with a large drawing area gets its exact size', () => {
  const vector = { ...EVERY, id: 'v', type: 'vector', w: 16, h: 16, path: 'M0 0h9v9z', viewBox: [0, 0, 1024, 1024], fillRule: 'nonzero', strokeWidth: 1, fill: '#000000' }
  assert.match(draw([vector]).join(), /transform="scale\(0\.015625\)"/)
  assert.match(draw([{ ...vector, viewBox: [0, 0, 60_000, 60_000] }]).join(), /transform="scale\(0\.00026666667\)"/)
  const cut = draw([frame('b', [], { fill: '#FFFFFF', clip: { path: 'M0 0h9v9z', viewBox: [0, 0, 30_000, 30_000] } })])
  assert.ok(cut.some((line) => line.includes('scale(0.0033333333 0.0016666667)')), cut.join('\n'))
})
test('round ends of a stroke are in the file, and flat ones are what an SVG has anyway', () => {
  const line = { ...EVERY, id: 'v', type: 'vector', w: 10, h: 10, path: 'M1 1L9 9', viewBox: [0, 0, 10, 10], fillRule: 'nonzero', stroke: '#000000', strokeWidth: 2 }
  assert.match(draw([{ ...line, strokeCap: 'round' }]).join(), /stroke-linecap="round" stroke-linejoin="round"/)
  assert.doesNotMatch(draw([{ ...line, strokeCap: 'butt' }]).join(), /stroke-line/)
})
test('the blur of an icon has room for a stroke outside its box', () => {
  const vector = { ...EVERY, id: 'v', type: 'vector', w: 24, h: 24, path: 'M0 0H24V24H0Z', viewBox: [0, 0, 24, 24], fillRule: 'nonzero', stroke: '#000000', strokeWidth: 20, blur: 1 }
  const lines = draw([vector], { v: { ink: [10, 10, 10, 10] } })
  assert.ok(lines.some((line) => line.includes('x="-16" y="-16" width="56" height="56"')), lines.join('\n'))
})
test('a line is a line, and one with a head an outline', () => {
  const line = { ...EVERY, id: 'l', name: 'l', type: 'line', stroke: '#000000', strokeWidth: 4, start: 'none', end: 'none' }
  assert.deepEqual(draw([line], { l: { h: 4 } }), ['<line id="l" x1="0" y1="2" x2="100" y2="2" stroke="#000000" stroke-width="4"/>'])
  // The head is 15 high, around a line of 4.
  assert.deepEqual(draw([{ ...line, end: 'arrow' }], { l: { h: 4 } }), ['<polygon id="l" points="0,0 82,0 82,-5.5 100,2 82,9.5 82,4 0,4" fill="#000000"/>'])
  assert.deepEqual(points(10, 4, true, true).map(({ x }) => x), [0, 5, 5, 5, 5, 10, 5, 5, 5, 5])
})
test('a photo is in the file once, and shows the same part', () => {
  const picture = { file: 'a.jpg', x: 0.5, y: 0, zoom: 2, brightness: 1, contrast: 1, grayscale: 0 }, photos = { 'a.jpg': { data: 'data:image/jpeg;base64,AA', w: 400, h: 100 } }
  const one = draw([frame('p', [], { picture })], {}, photos)
  assert.ok(one.includes('<image x="-150" y="0" width="400" height="100" href="data:image/jpeg;base64,AA" preserveAspectRatio="none"/>'), one.join('\n'))
  const two = draw([frame('p', [], { picture }), frame('q', [], { picture })], {}, photos).join('\n')
  assert.equal(two.split('base64').length, 2)
  assert.equal(two.split('<use ').length, 3)
  assert.ok(draw([frame('p', [], { picture })]).includes('<rect id="p" width="100" height="50" fill="#D4D4D4"/>'), 'one that is missing')
})
test('what blends in a frame that cuts still mixes with the fill of the frame', () => {
  const lines = draw([frame('page', ['a'], { clip: true, fill: '#FFD400', shadows: [{ x: 0, y: 4, blur: 0, spread: 0, color: '#000000' }] }), box('a', { fill: '#0044FF', blend: 'multiply' })])
  const at = lines.indexOf('<g clip-path="url(#clip)">')
  // The shadow is outside the frame, so it is not cut off.
  assert.ok(at > 0 && lines[at - 1] === '<rect y="4" width="100" height="50" fill="#000000"/>', lines.join('\n'))
  assert.equal(lines[at + 1], '<rect width="100" height="50" fill="#FFD400"/>')
  assert.equal(lines[at + 2], '<rect id="a" style="mix-blend-mode:multiply" width="100" height="50" fill="#0044FF"/>')
})
test('what nobody sees is left out, and what is around a layer has no id that is taken', () => {
  assert.deepEqual(draw([box('a', { opacity: 0, fill: '#000000' }), box('b')]), [])
  const lines = draw([frame('clip', ['a'], { clip: true }), box('a', { fill: '#000000' })])
  assert.ok(lines.includes('<clipPath id="clip-2">'), lines.join('\n'))
})
test('grain is a small picture that repeats, over the fill and under what is in the frame', () => {
  const lines = draw([frame('page', ['b'], { fill: '#FFFFFF', radius: 4, grain: 0.2, grainSize: 2 }), box('b', { kind: 'ellipse', fill: '#000000', grain: 0.5, grainSize: 2 })], {}, {}, 'data:tile')
  assert.deepEqual(lines, [
    '<defs>', '<pattern id="grain" patternUnits="userSpaceOnUse" width="512" height="512">', '<image width="512" height="512" href="data:tile" preserveAspectRatio="none"/>', '</pattern>', '</defs>',
    '<g id="page">', '<rect width="100" height="50" rx="4" fill="#FFFFFF"/>', '<rect width="100" height="50" rx="4" fill="url(#grain)" opacity="0.2"/>',
    '<g id="b">', '<ellipse cx="50" cy="25" rx="50" ry="25" fill="#000000"/>', '<ellipse cx="50" cy="25" rx="50" ry="25" fill="url(#grain)" opacity="0.5"/>', '</g>', '</g>',
  ])
})
test('the light, contrast and gray of a photo are a filter, in the order of the window', () => {
  const photos = { 'a.jpg': { data: 'data:a', w: 200, h: 100 } }, picture = { file: 'a.jpg', x: 0.5, y: 0.5, zoom: 1, brightness: 1.2, contrast: 1.5, grayscale: 0.25 }
  assert.deepEqual(draw([frame('a', [], { picture })], {}, photos), [
    '<defs>', '<filter id="photo" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">',
    '<feComponentTransfer>', ...['R', 'G', 'B'].map((part) => `<feFunc${part} type="linear" slope="1.2"/>`), '</feComponentTransfer>',
    '<feComponentTransfer>', ...['R', 'G', 'B'].map((part) => `<feFunc${part} type="linear" slope="1.5" intercept="-0.25"/>`), '</feComponentTransfer>',
    '<feColorMatrix type="saturate" values="0.75"/>', '</filter>', '</defs>',
    '<g id="a">', '<image x="0" y="0" width="100" height="50" href="data:a" preserveAspectRatio="none" filter="url(#photo)"/>', '</g>',
  ])
  const gray = draw([frame('a', [], { picture: { ...picture, brightness: 1, contrast: 1, grayscale: 1 } })], {}, photos)
  assert.ok(gray.includes('<feColorMatrix type="saturate" values="0"/>') && !gray.some((line) => line.includes('feFunc')), 'only what is changed')
})

test('turned letters are a line that is turned, and a gradient in them is not', () => {
  const runs = [{ x: 4, y: 19, words: 'Side' }], color = { type: 'linear', angle: 180, stops: [{ at: 0, color: '#FF0000' }, { at: 1, color: '#0000FF' }] }
  const lines = draw([text('t', { direction: 'turned', letterSpacing: 0.1, color })], { t: { x: 5, y: 6, w: 28, h: 90, runs } }).join('\n')
  assert.match(lines, /<text [^>]*transform="translate\(28 0\) rotate\(90\)"[^>]* letter-spacing="2"[^>]*><tspan x="4" y="19">Side<\/tspan><\/text>/)
  assert.match(lines, /<linearGradient [^>]*x1="14" y1="0" x2="14" y2="90" gradientTransform="translate\(0 28\) rotate\(-90\)"/)
  assert.match(lines, /translate\(5 6\)/)
})
test('upright letters have a place each, and Japanese ones their other shape', () => {
  const runs = [{ x: 4, y: 19, words: 'O' }, { x: 6, y: 39, words: 'n' }], write = (words: string) => draw([text('t', { direction: 'upright', letterSpacing: 0.1, text: words })], { t: { runs } }).join('')
  assert.match(write('On'), /<tspan x="4" y="19">O<\/tspan><tspan x="6" y="39">n<\/tspan>/)
  assert.doesNotMatch(write('On'), /letter-spacing|vert|rotate/)
  assert.match(write('ー、'), /style="font-feature-settings: 'vert'"/)
})
test('a text is where it is, in every direction', () => {
  for (const direction of ['across', 'upright', 'turned']) {
    const lines = draw([text('t', { direction })], { t: { x: 30, y: 40, w: 28, h: 90, runs: [{ x: 0, y: 19, words: 'Hi' }] } }).join('')
    assert.match(lines, /transform="translate\(30 40\)"/, direction)
  }
})

test('the part of a photo in front is drawn again over what is in the frame', () => {
  const photos = { 'a.jpg': { data: 'data:a', w: 200, h: 100 } }, picture = { file: 'a.jpg', x: 0.5, y: 0.5, zoom: 1, brightness: 1, contrast: 1, grayscale: 0, front: { path: 'M0 0h1v1z', viewBox: [0, 0, 20, 10] } }
  const lines = draw([frame('p', ['t'], { picture }), box('t', { fill: '#D6006C' })], {}, photos), word = lines.findIndex((line) => line.includes('id="t"'))
  assert.ok(lines.includes('<path d="M0 0h1v1z" transform="translate(0 0) scale(5 5) translate(0 0)"/>'), lines.join('\n'))
  assert.equal(lines.filter((line) => line.includes('data:a')).length, 1)
  const over = lines.findIndex((line, i) => i > word && line.includes('clip-path'))
  assert.ok(word > 0 && over > word && lines.slice(word).some((line) => line.startsWith('<use href="#photo"')), lines.join('\n'))
  // Without the photo there is nothing to put in front.
  assert.ok(!draw([frame('p', [], { picture })], {}, {}).join('').includes('clipPath'))
})
test('a photo that can be seen through is not drawn twice in the same place', () => {
  const front = { path: 'M0 0h1v1z', viewBox: [0, 0, 20, 10] }, picture = { file: 'a.png', x: 0.5, y: 0.5, zoom: 1, brightness: 1, contrast: 1, grayscale: 0, front }
  const of = (...clear: string[]) => draw([frame('p', ['t'], { fill: '#FFFFFF', picture }), box('t', { fill: '#D6006C' })], {}, { 'a.png': { data: 'data:a', w: 200, h: 100, clear: new Set(clear) } })
  const lines = of('p'), fill = lines.findIndex((line) => line.includes('#FFFFFF') && line.includes('width="100"') && !line.includes('mask')), under = lines.indexOf('<g mask="url(#under)">')
  // Under the hole is the fill of the frame, which is there once.
  assert.ok(fill > 0 && under > fill, lines.join('\n'))
  // A little smaller on every side than the part in front, or the line between them could be seen.
  const shifts = lines.flatMap((line) => /transform="(translate\(-?1 -?1\)) /.exec(line)?.[1] ?? [])
  assert.deepEqual(shifts.toSorted(), ['translate(-1 -1)', 'translate(-1 1)', 'translate(1 -1)', 'translate(1 1)'])
  assert.ok(!lines.join().includes('evenodd'))
  assert.ok(!of().join().includes('mask'), 'what lies twice there is the same')
  assert.ok(!of('q').join().includes('mask'), 'another frame can have a part of the same photo in front that is clear')
})
