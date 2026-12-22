import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { WebSocket } from 'ws'
import { createApp } from './app.ts'
import { Store } from './store.ts'

const dir = mkdtempSync(join(tmpdir(), 'magenta-'))
after(() => rmSync(dir, { recursive: true }))
const op = { op: 'create' as const, parent: null, node: { id: 'a', name: 'A', type: 'frame' } }

async function start(file: string) {
  const store = new Store(join(dir, file)), server = createApp(store)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as AddressInfo
  const post = (path: string, data: unknown, headers = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data) })
  return { store, server, port, post }
}

test('saves every change, survives a restart, and undoes and redoes', async () => {
  const { store, server, post } = await start('a.json')
  assert.equal((await post('/api/ops', { ops: [op] })).status, 200)
  assert.deepEqual(new Store(join(dir, 'a.json')).doc, store.doc)
  await post('/api/undo', {})
  assert.deepEqual(store.doc.roots, [])
  await post('/api/redo', {})
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8')).roots, ['a'])
  server.close()
})
test('explains bad requests and leaves the design alone', async () => {
  const { store, server, post } = await start('b.json')
  const res = await post('/api/ops', { ops: [{ op: 'delete', id: 'nope' }] })
  assert.equal(res.status, 400)
  assert.match(((await res.json()) as { error: string }).error, /No node "nope"/)
  assert.deepEqual(store.doc.roots, [])
  server.close()
})
test('refuses other websites, rebound hosts and non-JSON posts', async () => {
  const { store, server, port, post } = await start('c.json')
  assert.equal((await post('/api/ops', { ops: [op] }, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await post('/api/ops', { ops: [op] }, { 'content-type': 'text/plain' })).status, 400)
  const rebound = await new Promise((r) => request({ host: '127.0.0.1', port, path: '/api/doc', headers: { host: 'evil.example' } }, (res) => { res.resume(); r(res.statusCode) }).end())
  assert.equal(rebound, 403)
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://evil.example' })
  assert.match(String(await new Promise((r) => socket.on('error', r))), /401/)
  assert.deepEqual(store.doc.roots, [])
  server.close()
})
test('never overwrites a damaged file', () => {
  const file = join(dir, 'broken.json')
  writeFileSync(file, '{ "version": 1')
  assert.throws(() => new Store(file))
  assert.equal(readFileSync(file, 'utf8'), '{ "version": 1')
})
