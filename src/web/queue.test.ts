import assert from 'node:assert/strict'
import { test } from 'node:test'
import { merged, queue } from './queue.ts'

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
test('asking again while it runs makes it run once more, however often', async () => {
  let runs = 0, files = 1
  const load = merged(async () => { runs++; const found = files; await wait(5); return found })
  const first = load()
  files = 2
  const later = [load(), load(), load()]
  assert.equal(await first, 1)
  assert.deepEqual(await Promise.all(later), [2, 2, 2], 'each hears of what was there when it asked')
  assert.equal(runs, 2)
  files = 3
  assert.equal(await load(), 3)
  assert.equal(runs, 3)
})
test('it runs again after it failed', async () => {
  let runs = 0
  const load = merged(async () => { if (++runs === 1) throw 'gone'; return runs })
  const first = load(), second = load()
  await assert.rejects(first, (error) => error === 'gone')
  assert.equal(await second, 2)
})
