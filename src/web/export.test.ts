import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lost } from './export.ts'
import type { Doc } from './generated/Doc.ts'
import { grow } from './tree.ts'

const frame = (id: string, children: string[], more: object = {}) => ({ id, name: id, type: 'frame', opacity: 1, glass: 0, children, ...more })
const text = (id: string, more: object = {}) => ({ id, name: id, type: 'text', opacity: 1, text: 'Hi', accents: [], ...more })
const tree = (...nodes: { id: string; children?: string[] }[]) => {
  const inside = new Set(nodes.flatMap(({ children }) => children ?? []))
  return grow({ version: 11, name: 'T', tokens: {}, textStyles: { title: { font: 'Fraunces' } }, pages: [{ id: 'canvas', name: 'Page 1', roots: nodes.filter(({ id }) => !inside.has(id)).map(({ id }) => id) }], nodes: Object.fromEntries(nodes.map((node) => [node.id, node])) } as unknown as Doc)
}

test('an SVG with only shapes loses nothing', () => {
  assert.deepEqual(lost(tree(frame('a', [])), null), [])
})
test('an SVG names the fonts that the other computer needs, each once', () => {
  const page = tree(frame('a', ['t', 'u']), text('t', { font: 'Inter', accents: [{ words: 'Hi', nth: 1, font: 'JetBrains Mono' }] }), text('u', { font: 'Inter' }), text('s', { style: 'title' }))
  assert.deepEqual(lost(page, 't'), ['Texts need the fonts Inter and JetBrains Mono on the computer that opens the file.'])
  assert.deepEqual(lost(page, 's'), ['Texts need the font Fraunces on the computer that opens the file.'])
  assert.deepEqual(lost(page, null), ['Texts need the fonts Inter, JetBrains Mono and Fraunces on the computer that opens the file.'])
})
test('an SVG says that glass loses its blur, only when glass is exported', () => {
  const page = tree(frame('a', ['g', 'h']), frame('g', [], { glass: 12 }), frame('h', []))
  assert.deepEqual(lost(page, 'a'), ['Glass is exported without the blur behind it.'])
  assert.deepEqual(lost(page, 'h'), [])
})
test('what nobody sees is not in the file, so nothing is said about it', () => {
  assert.deepEqual(lost(tree(frame('a', ['b']), frame('b', ['t'], { opacity: 0, glass: 4 }), text('t', { font: 'Inter' })), null), [])
})
