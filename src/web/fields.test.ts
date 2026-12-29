import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { fields, fitting, FONTS, inShort, typed, type Field } from './fields.ts'
import type { Check } from './generated/Check.ts'
import type { FrameNode, Node } from './node.ts'

const base = { id: 'a', name: 'A', x: 0, y: 0, w: 'hug', h: 'hug', opacity: 1, blur: 0, blend: 'normal', rotation: 0, free: false, intended: [] as Check[] } as const
const frame = (more: Partial<FrameNode> = {}): Node => ({
  ...base, type: 'frame', strokeWidth: 1, radius: 0, layout: 'none', gap: 0, padding: 0, align: 'start', justify: 'start', clip: false, glass: 0, grain: 0, grainSize: 1, shadows: [], children: [], ...more,
})
const text: Node = { ...base, type: 'text', text: 'Hi', color: '#1A1A1A', font: 'Inter', size: 16, weight: 400, lineHeight: 1.4, letterSpacing: 0, italic: false, textAlign: 'left', direction: 'across', accents: [] }
const vector: Node = { ...base, type: 'vector', strokeWidth: 1, viewBox: [0, 0, 24, 24], path: 'M0 0', fillRule: 'nonzero', strokeCap: 'butt' }
const shape = (kind: 'rectangle' | 'ellipse'): Node => ({ ...base, type: 'shape', w: 100, h: 100, kind, strokeWidth: 1, radius: 0, grain: 0, grainSize: 1, shadows: [] })
const { h: _, ...flat } = base
const line: Node = { ...flat, type: 'line', w: 100, stroke: '#1A1A1A', strokeWidth: 1, start: 'none', end: 'none' }
const keys = (node: Node, parent: 'none' | 'row' | 'column' | 'group' = 'none') => fields(node, parent).map(([key]) => key)
const field = (node: Node, key: string) => new Map(fields(node, 'none')).get(key)!
const FLOW = ['gap', 'padding', 'align', 'justify']

test('a frame has the properties of a layout only with a layout', () => {
  assert.deepEqual(FLOW.filter((key) => keys(frame()).includes(key)), [])
  assert.deepEqual(FLOW.filter((key) => keys(frame({ layout: 'row' })).includes(key)), FLOW)
})
test('a position only shows where it does something', () => {
  for (const node of [frame(), text, vector]) {
    assert.deepEqual(keys(node).slice(0, 3), ['name', 'x', 'y'])
    for (const parent of ['row', 'column'] as const) assert.deepEqual(keys(node, parent).slice(0, 4), ['name', 'free', 'w', 'h'])
  }
})
test('a fill and stroke that are not there can still be added', () => {
  for (const node of [frame(), vector]) assert.ok(keys(node).includes('fill') && keys(node).includes('stroke'))
})
test('a picture is named after the fill, once there is one', () => {
  const photo = frame({ picture: { file: 'beach.jpg', x: 0.5, y: 0.5, zoom: 1, brightness: 1, contrast: 1, grayscale: 0 } })
  assert.ok(!keys(frame()).includes('picture'))
  assert.equal(keys(photo)[keys(photo).indexOf('fill') + 1], 'picture')
})
test('the size of grain only shows once there is grain', () => {
  for (const [without, grainy] of [[frame(), frame({ grain: 0.2 })], [shape('ellipse'), { ...shape('ellipse'), grain: 0.2 } as Node]] as const) {
    assert.deepEqual([keys(without).includes('grain'), keys(without).includes('grainSize')], [true, false])
    assert.ok(keys(grainy).includes('grainSize'))
  }
})
test('every layer can be made soft, mixed and turned', () => {
  for (const node of [frame(), text, vector]) assert.deepEqual(['blur', 'blend', 'rotation'].filter((key) => !keys(node, 'row').includes(key)), [])
})
test('each type of layer has its own properties', () => {
  assert.deepEqual(['text', 'color', 'size', 'weight'].filter((key) => !keys(text).includes(key)), [])
  assert.deepEqual(['path', 'viewBox'].map((key) => field(vector, key).kind), ['shown', 'shown'])
  for (const node of [frame(), text, vector]) assert.deepEqual(['id', 'type', 'children'].filter((key) => keys(node).includes(key)), [])
})

test('only a rectangle has corners to round', () => {
  assert.ok(keys(shape('rectangle')).includes('radius'))
  assert.ok(!keys(shape('ellipse')).includes('radius'))
  for (const kind of ['rectangle', 'ellipse'] as const) assert.deepEqual(['kind', 'fill', 'stroke', 'shadows'].filter((key) => !keys(shape(kind)).includes(key)), [])
})
test('a line has a length and a thickness, and no height', () => {
  assert.deepEqual(['w', 'strokeWidth', 'stroke'].map((key) => field(line, key).label), ['Length', 'Thickness', 'Color'])
  assert.ok(!keys(line).includes('h'))
})
test('what holds nothing cannot hug', () => {
  assert.deepEqual([field(shape('ellipse'), 'w').kind, field(shape('ellipse'), 'h').kind, field(line, 'w').kind], ['side', 'side', 'side'])
  assert.deepEqual([of('side', '12'), of('side', 'fill'), of('side', '')], [12, 'fill', null])
})

test('a text with a style has no letters of its own to change', () => {
  const letters = ['font', 'size', 'weight', 'lineHeight', 'letterSpacing', 'italic'], styled: Node = { ...base, type: 'text', text: 'Hi', color: '#1A1A1A', style: 'body', textAlign: 'left', direction: 'across', accents: [] }
  assert.deepEqual(letters.filter((key) => !keys(text).includes(key)), [])
  assert.deepEqual(letters.filter((key) => keys(styled).includes(key)), [])
  for (const node of [text, styled]) assert.deepEqual(['color', 'style', 'textAlign'].filter((key) => !keys(node).includes(key)), [])
})

const of = (kind: Exclude<Field['kind'], 'choice'>, draft: string) => typed({ kind, label: '' }, draft)
test('numbers are read, with spaces around them', () => {
  for (const kind of ['number', 'size', 'measure'] as const) assert.deepEqual([' 12 ', '1.5', '-3', '0'].map((draft) => of(kind, draft)), [12, 1.5, -3, 0])
})
test('an empty field asks for the default, but a text may be empty', () => {
  assert.deepEqual((['number', 'size', 'measure', 'color', 'word'] as const).map((kind) => of(kind, ' ')), [null, null, null, null, null])
  assert.deepEqual([of('text', ''), of('lines', ''), of('lines', ' 12 ')], ['', '', ' 12 '])
})
test('words and tokens stay as they are', () => {
  assert.deepEqual([of('size', 'hug'), of('measure', '$space'), of('color', ' $ink '), of('color', '#FFF')], ['hug', '$space', '$ink', '#FFF'])
})
test('what makes no sense is passed on, so that Rust can say why', () => {
  assert.deepEqual(['1,5', 'big', 'Infinity', '12px'].map((draft) => of('number', draft)), ['1,5', 'big', 'Infinity', '12px'])
})
test('only tokens that fit a field are offered', () => {
  const tokens = { ink: '#111111', space: 8 }, fit = (kind: Exclude<Field['kind'], 'choice'>) => fitting({ kind, label: '' }, tokens)
  for (const kind of ['color', 'fill'] as const) assert.deepEqual(fit(kind), [['$ink', '#111111']])
  assert.deepEqual(fit('measure'), [['$space', 8]])
  assert.deepEqual([...fit('number'), ...fit('text')], [])
})

test('every font in the list comes with the app, and the other way around', () => {
  const css = readFileSync(new URL('fonts.css', import.meta.url), 'utf8')
  const files = [...css.matchAll(/@import '(.+)'/g)].map(([, file]) => readFileSync(new URL(`../../node_modules/${file}`, import.meta.url), 'utf8'))
  const families = files.flatMap((file) => [...file.matchAll(/font-family: '(.+?)(?: Variable)?'/g)].map(([, name]) => name))
  assert.deepEqual([...new Set(families)].sort(), [...FONTS].sort())
})
test('a font can be typed, and an empty field asks for the default', () => {
  assert.deepEqual([of('font', ' Lora '), of('font', '')], ['Lora', null])
})
test('in a group nothing can fill what is around it, because the group is as large as what is in it', () => {
  const kinds = (node: Node) => { const all = new Map(fields(node, 'group')); return [all.get('w')?.kind, all.get('h')?.kind] }
  assert.deepEqual([frame(), text, shape('ellipse'), line].map(kinds), [['content', 'content'], ['content', 'content'], ['number', 'number'], ['number', undefined]])
  assert.deepEqual(keys(text, 'group'), keys(text))
  assert.equal(typed({ kind: 'content', label: 'Width' }, ' 12 '), 12)
})
test('the ends of a stroke are only there with a stroke', () => {
  assert.equal(keys(vector).includes('strokeCap'), false)
  assert.equal(keys({ ...vector, stroke: '#000000' }).includes('strokeCap'), true)
})
test('padding is typed as one value, two or four', () => {
  assert.deepEqual(['12', ' $space ', '96 $margin', '96, 48', '1 2 3 $m', ''].map((draft) => of('padding', draft)), [12, '$space', [96, '$margin'], [96, 48], { top: 1, right: 2, bottom: 3, left: '$m' }, null])
  assert.equal(of('padding', '1 2 3'), '1 2 3', 'Rust says what is wrong with it')
  for (const draft of ['12', '96 $margin', '1 2 3 $m']) assert.equal(inShort(of('padding', draft) as Parameters<typeof inShort>[0]), draft)
})
test('in a row or column a layer can be free, and then its position shows', () => {
  for (const node of [frame({ free: true }), { ...text, free: true }]) {
    assert.deepEqual(keys(node, 'row').slice(0, 4), ['name', 'x', 'y', 'free'])
    for (const parent of ['none', 'group'] as const) assert.equal(keys(node, parent).includes('free'), false, 'it does nothing there')
  }
})
test('a place and a size can be a token, except in what is measured', () => {
  const kinds = (node: Node) => ['x', 'w'].map((key) => field(node, key).kind)
  assert.deepEqual([frame(), shape('ellipse'), text].map(kinds), [['measure', 'size'], ['measure', 'side'], ['measure', 'size']])
  assert.deepEqual((['size', 'side', 'content', 'number'] as const).map((kind) => fitting({ kind, label: '' }, { ink: '#111111', space: 8 }).length), [1, 1, 1, 0])
  const group = { ...base, type: 'group', w: 10, h: 10, children: [] } as Node
  assert.deepEqual(kinds(group), ['number', 'number'])
})
