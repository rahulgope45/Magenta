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
  const pictures = drawer((name) => { asked.push(name); return new Promise((go, stop) => { ready = go; fail = stop }) }, ({ name }, preview) => shown.push(`${name}: ${preview}`))
  return { asked, shown, pictures, ready: async (drawn = true) => { ready(drawn); await settle() }, fail: async () => { fail('broken'); await settle() } }
}

test('draws what is missing or old, one after the other', async () => {
  const { asked, shown, pictures, ready } = setUp()
  pictures.draw([design('a'), design('b', 'new'), design('c', 'old')])
  assert.deepEqual(asked, ['a'], 'one at a time, because each takes a window of its own')
  await ready()
  assert.deepEqual([asked, shown], [['a', 'c'], ['a: new']])
  await ready()
  assert.deepEqual([asked, shown], [['a', 'c'], ['a: new', 'c: new']])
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

test('says that an emptied design has no picture any more', async () => {
  const { shown, pictures, ready } = setUp()
  pictures.draw([design('emptied', 'old')])
  await ready(false)
  assert.deepEqual(shown, ['emptied: none'])
})

test('tries what failed once for each list, so also after it came back from the trash', async () => {
  const { asked, shown, pictures, ready, fail } = setUp()
  pictures.draw([design('slow'), design('b')])
  await fail()
  await ready()
  assert.deepEqual([asked, shown], [['slow', 'b'], ['b: new']], 'and not again and again')
  pictures.draw([design('slow'), design('b')])
  assert.deepEqual(asked, ['slow', 'b', 'slow'])
})

test('a new picture has a new address, and any name fits in one', () => {
  assert.equal(previewAddress(design('A b?/%', 'new', 5)), 'preview://localhost/A%20b%3F%2F%25?5-new')
  assert.notEqual(previewAddress(design('a', 'old', 5)), previewAddress(design('a', 'new', 5)))
})
