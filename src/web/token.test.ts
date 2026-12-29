import assert from 'node:assert/strict'
import { test } from 'node:test'
import { letters, padded, resolve, sidesOf } from './token.ts'
import type { TextNode } from './node.ts'

const styles = { body: { font: 'Inter', size: '$base', weight: 400, lineHeight: 1.4, letterSpacing: 0, italic: false } }
const text = (more: Partial<TextNode>): TextNode => ({ id: 'a', name: 'A', x: 0, y: 0, w: 'hug', h: 'hug', opacity: 1, blur: 0, blend: 'normal', rotation: 0, free: false, intended: [], text: 'Hi', color: '#1A1A1A', textAlign: 'left', direction: 'across', accents: [], ...more })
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
test('padding is for all sides, for two and two, or for each', () => {
  assert.deepEqual([12, [8, '$base'], { top: 1, left: '$base' }].map((padding) => sidesOf(padding as Parameters<typeof sidesOf>[0])), [
    { top: 12, right: 12, bottom: 12, left: 12 }, { top: 8, right: '$base', bottom: 8, left: '$base' }, { top: 1, right: 0, bottom: 0, left: '$base' },
  ])
  assert.equal(padded({ base: 18 }, [8, '$base']), '8px 18px 8px 18px')
})
