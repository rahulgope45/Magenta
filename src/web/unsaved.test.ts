import assert from 'node:assert/strict'
import { test } from 'node:test'
import { unsaved } from './unsaved.ts'

const works = async () => 7
const refused = () => Promise.reject('Disk full')

test('closes when everything could be saved', async () => {
  const work = unsaved()
  work.closing(false)
  assert.equal(await work.save(works), 7)
  assert.equal(work.objection('close'), null)
})
test('a refused save keeps it open once, and says why', async () => {
  const work = unsaved()
  work.closing(false)
  await assert.rejects(work.save(refused), (error) => error === 'Disk full')
  assert.match(work.objection('close') ?? '', /^Not closed.*Close again.*Disk full$/)
  work.closing(false)
  await assert.rejects(work.save(refused))
  assert.equal(work.objection('close'), null, 'the user was told')
})
test('something refused long ago counts only while it is still in a field', async () => {
  const work = unsaved()
  await assert.rejects(work.save(refused))
  work.closing(false)
  assert.equal(work.objection('close'), null)
  work.closing(true)
  assert.match(work.objection('close') ?? '', /Disk full$/)
})
test('asks again once something was saved since, and in the next design', async () => {
  const work = unsaved()
  work.closing(true)
  assert.notEqual(work.objection('close'), null)
  await work.save(works)
  work.closing(true)
  assert.notEqual(work.objection('close'), null)
  work.closing(true)
  assert.equal(work.objection('close'), null, 'closed')
  work.closing(true)
  assert.notEqual(work.objection('close'), null, 'another design')
})
test('another page is held back in the same way, in its own words', async () => {
  const work = unsaved()
  work.closing(false)
  await assert.rejects(work.save(refused))
  assert.match(work.objection('page') ?? '', /^This page stays open.*Choose the other one again.*Disk full$/)
  work.closing(false)
  await assert.rejects(work.save(refused))
  assert.equal(work.objection('page'), null, 'the user was told')
})
test('someone who was told about another page is still told before closing', async () => {
  const work = unsaved()
  work.closing(true)
  assert.match(work.objection('page') ?? '', /^This page stays open/)
  work.closing(true)
  assert.match(work.objection('close') ?? '', /^Not closed/)
  work.closing(true)
  assert.equal(work.objection('close'), null, 'the user was told')
})
