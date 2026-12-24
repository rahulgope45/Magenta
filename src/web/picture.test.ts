import assert from 'node:assert/strict'
import { test } from 'node:test'
import { address } from './picture.ts'

test('the address of a picture holds any name it can have', () => {
  assert.equal(address('beach.jpg'), 'picture://localhost/beach.jpg')
  assert.equal(address('50% off? #1 café.png'), 'picture://localhost/50%25%20off%3F%20%231%20caf%C3%A9.png')
})
