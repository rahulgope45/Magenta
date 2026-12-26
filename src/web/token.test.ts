import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TextNode } from './generated/TextNode.ts'
import { letters, resolve } from './token.ts'

const styles = { body: { font: 'Inter', size: '$base', weight: 400, lineHeight: 1.4, letterSpacing: 0, italic: false } }
const text = (more: Partial<TextNode>): TextNode => ({ id: 'a', name: 'A', x: 0, y: 0, w: 'hug', h: 'hug', opacity: 1, blur: 0, blend: 'normal', rotation: 0, text: 'Hi', color: '#1A1A1A', textAlign: 'left', accents: [], ...more })
const own = { font: 'Lora', size: 20, weight: 700, lineHeight: 1.2, letterSpacing: -0.02, italic: true }

test('a text has the letters of its style, or its own', () => {
  assert.equal(letters(styles, text({ style: 'body' })), styles.body)
  assert.equal(letters(styles, text(own)).size, 20)
})
test('a style wins in a preview, which still has the old letters', () => {
  assert.equal(letters(styles, text({ ...own, style: 'body' })), styles.body)
})
test('the size of a style can be a token', () => {
  assert.equal(resolve({ base: 18 }, letters(styles, text({ style: 'body' })).size), 18)
})
