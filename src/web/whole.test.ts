import assert from 'node:assert/strict'
import { test } from 'node:test'
import { whole } from './whole.ts'

const old = { size: 16, weight: 400 }
/** A save that is answered by hand. */
const slow = () => {
  const sent: object[] = [], answer: ((worked: boolean) => void)[] = []
  return { sent, answer, save: (value: object) => { sent.push(value); return new Promise<boolean>((done) => answer.push(done)) } }
}

test('a second change has the first in it, also before that is on screen', async () => {
  const { sent, answer, save } = slow(), put = whole()
  const first = put('body', old, 'size', 20, save), second = put('body', old, 'weight', 700, save)
  assert.deepEqual(sent, [{ size: 20, weight: 400 }, { size: 20, weight: 700 }])
  answer.forEach((done) => done(true))
  assert.deepEqual(await Promise.all([first, second]), [true, true])
})
test('a change that is done or refused is not sent again', async () => {
  const { sent, answer, save } = slow(), put = whole()
  const first = put('body', old, 'size', 'big', save)
  answer[0]!(false)
  assert.equal(await first, false)
  void put('body', old, 'weight', 700, save)
  assert.deepEqual(sent[1], { size: 16, weight: 700 })
})
test('styles do not get the changes of each other', () => {
  const { sent, save } = slow(), put = whole()
  void put('body', old, 'size', 20, save)
  void put('heading', old, 'weight', 700, save)
  assert.deepEqual(sent[1], { size: 16, weight: 700 })
})
