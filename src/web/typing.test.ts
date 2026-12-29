import assert from 'node:assert/strict'
import { test } from 'node:test'
import { typingFirst } from './typing.ts'

test('Ctrl+Z is for the typing while there is any, and then for the design', () => {
  const turn = typingFirst()
  turn.typed(false)
  assert.ok(turn.isTyping('2', false))
  turn.typed(true)
  assert.ok(!turn.isTyping('', false))
})
test('typing that was undone comes back, also in an empty field', () => {
  const turn = typingFirst()
  assert.ok(!turn.isTyping('', true), 'nothing was typed')
  turn.typed(true)
  assert.ok(turn.isTyping('', true))
})
test('after an undo in the design, redo is for the design too', () => {
  const turn = typingFirst()
  turn.typed(true)
  turn.isTyping('', false)
  assert.ok(!turn.isTyping('', true))
})
test('once the field is done with, redo is for the design', () => {
  const turn = typingFirst()
  turn.typed(true)
  turn.done()
  assert.ok(!turn.isTyping('', true))
})
