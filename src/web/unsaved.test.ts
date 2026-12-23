import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unsaved } from './unsaved.ts'

const works = async () => 7
const refused = () => Promise.reject('Disk full')

test('closes when everything could be saved', async () => {
  const work = unsaved()
  work.closing(false)
  assert.equal(await work.save(works), 7)
  assert.equal(work.objection(), null)
})
test('a refused save keeps it open once, and says why', async () => {
  const work = unsaved()
  work.closing(false)
  await assert.rejects(work.save(refused), (error) => error === 'Disk full')
  assert.match(work.objection() ?? '', /^Not closed.*Close again.*Disk full$/)
  work.closing(false)
  await assert.rejects(work.save(refused))
  assert.equal(work.objection(), null, 'the user was told')
})
test('something refused long ago counts only while it is still in a field', async () => {
  const work = unsaved()
  await assert.rejects(work.save(refused))
  work.closing(false)
  assert.equal(work.objection(), null)
  work.closing(true)
  assert.match(work.objection() ?? '', /Disk full$/)
})
test('asks again once something was saved since, and in the next design', async () => {
  const work = unsaved()
  work.closing(true)
  assert.notEqual(work.objection(), null)
  await work.save(works)
  work.closing(true)
  assert.notEqual(work.objection(), null)
  work.closing(true)
  assert.equal(work.objection(), null, 'closed')
  work.closing(true)
  assert.notEqual(work.objection(), null, 'another design')
})
