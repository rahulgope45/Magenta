import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queue } from './queue.ts'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

test('runs one action at a time, in the order they were asked for', async () => {
  const inOrder = queue(), log: string[] = []
  const action = (name: string, ms: number) => inOrder(async () => { log.push(`${name} starts`); await wait(ms); log.push(`${name} ends`); return name })
  assert.deepEqual(await Promise.all([action('undo', 20), action('close', 0)]), ['undo', 'close'])
  assert.deepEqual(log, ['undo starts', 'undo ends', 'close starts', 'close ends'])
})
test('a failed action reports its error, and the next one still runs', async () => {
  const inOrder = queue()
  const failed = inOrder(() => Promise.reject('disk full')), next = inOrder(async () => 'saved')
  await assert.rejects(failed, (error) => error === 'disk full')
  assert.equal(await next, 'saved')
})
