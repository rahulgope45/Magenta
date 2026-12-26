import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DesignInfo } from './design.ts'
import { drawer, previewAddress } from './previews.ts'

const design = (name: string, preview: DesignInfo['preview'] = 'none', modified = 1): DesignInfo => ({ name, preview, modified })
const settle = () => new Promise((go) => setTimeout(go, 0))

/** A drawer whose pictures are ready when the test says so. */
function setUp() {
  const asked: string[] = [], shown: string[] = []
  let ready: ((drawn: boolean) => void) = () => {}, fail: (error: unknown) => void = () => {}
  const pictures = drawer((name) => { asked.push(name); return new Promise((go, stop) => { ready = go; fail = stop }) }, ({ name }) => shown.push(name))
  return { asked, shown, pictures, ready: async (drawn = true) => { ready(drawn); await settle() }, fail: async () => { fail('broken'); await settle() } }
}

test('draws what is missing or old, one after the other', async () => {
  const { asked, shown, pictures, ready } = setUp()
  pictures.draw([design('a'), design('b', 'new'), design('c', 'old')])
  assert.deepEqual(asked, ['a'], 'one at a time, because each takes a window of its own')
  await ready()
  assert.deepEqual([asked, shown], [['a', 'c'], ['a']])
  await ready()
  assert.deepEqual([asked, shown], [['a', 'c'], ['a', 'c']])
})

test('goes on with the newest list, and never draws two at once', async () => {
  const { asked, pictures, ready } = setUp()
  pictures.draw([design('a'), design('b')])
  pictures.draw([design('a'), design('c')])
  assert.deepEqual(asked, ['a'])
  await ready()
  assert.deepEqual(asked, ['a', 'c'])
  await ready()
  assert.deepEqual(asked, ['a', 'c'])
})

test('stops when the list goes away', async () => {
  const { asked, pictures, ready } = setUp()
  pictures.draw([design('a'), design('b')])
  pictures.draw([])
  await ready()
  assert.deepEqual(asked, ['a'])
})

test('tries an empty or broken design again only when it has changed', async () => {
  const { asked, shown, pictures, ready, fail } = setUp()
  pictures.draw([design('empty'), design('broken')])
  await ready(false)
  await fail()
  assert.deepEqual([asked, shown], [['empty', 'broken'], []])
  pictures.draw([design('empty'), design('broken')])
  assert.equal(asked.length, 2)
  pictures.draw([design('empty', 'none', 2), design('broken')])
  assert.deepEqual(asked, ['empty', 'broken', 'empty'])
})

test('a new picture has a new address, and any name fits in one', () => {
  assert.equal(previewAddress(design('A b?/%', 'new', 5)), 'preview://localhost/A%20b%3F%2F%25?5-new')
  assert.notEqual(previewAddress(design('a', 'old', 5)), previewAddress(design('a', 'new', 5)))
})
