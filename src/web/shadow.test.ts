import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FrameNode } from './generated/FrameNode.ts'
import { boxShadow } from './shadow.ts'

const tokens = { line: '#112233', thick: 3, glow: '#D6006C80' }
const frame = (props: Partial<FrameNode>) => ({ strokeWidth: 1, shadows: [], ...props }) as unknown as FrameNode
const shadow = (props: object) => ({ x: 0, y: 0, blur: 0, spread: 0, color: '#000000', ...props })

test('no stroke and no shadows is no CSS', () => {
  assert.equal(boxShadow(frame({}), tokens), undefined)
})
test('a stroke is drawn inside, so it never changes the layout', () => {
  assert.equal(boxShadow(frame({ stroke: '#112233', strokeWidth: 2 }), tokens), 'inset 0 0 0 2px #112233')
})
test('a gradient is not a shadow, and is drawn in another way', () => {
  const stroke = { type: 'linear', angle: 0, stops: [] } as const
  assert.equal(boxShadow(frame({ stroke: { ...stroke, stops: [] } }), tokens), undefined)
})
test('the stroke is on top, and shadows keep their order', () => {
  const css = boxShadow(frame({ stroke: '#112233', shadows: [shadow({ x: 1, y: 4, blur: 16, spread: -2 }), shadow({ y: 1, color: '#00000033' })] }), tokens)
  assert.equal(css, 'inset 0 0 0 1px #112233, 1px 4px 16px -2px #000000, 0px 1px 0px 0px #00000033')
})
test('tokens are replaced by their values', () => {
  const css = boxShadow(frame({ stroke: '$line', strokeWidth: '$thick', shadows: [shadow({ blur: 8, color: '$glow' })] }), tokens)
  assert.equal(css, 'inset 0 0 0 3px #112233, 0px 0px 8px 0px #D6006C80')
})
