import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notices, shipped } from './licenses.ts'

test('a text that several have is there once, with all their names', () => {
  const text = notices([
    { name: 'b', version: '2.0.0', license: 'MIT', texts: ['Same words\n'] },
    { name: 'a', version: '1.0.0', license: 'MIT', texts: ['Same words'] },
    { name: 'c', version: '3.0.0', license: 'Apache-2.0', texts: [] },
  ])
  assert.equal(text.split('Same words').length, 2)
  assert.match(text, /a 1\.0\.0 \(MIT\)\nb 2\.0\.0 \(MIT\)\n\nSame words/)
  assert.match(text, /c 3\.0\.0 \(Apache-2\.0\)/, 'also one that brings no text')
})
test('only what is in the programs counts, not what builds or tests them', () => {
  const crate = (id: string, kinds: (string | null)[] = [null]) => ({ pkg: id, dep_kinds: kinds.map((kind) => ({ kind })) })
  const nodes = [
    { id: 'magenta', deps: [crate('gtk'), crate('tauri-build', ['build']), crate('tempfile', ['dev'])] },
    { id: 'gtk', deps: [crate('glib', ['build', null])] }, { id: 'glib', deps: [] }, { id: 'tauri-build', deps: [crate('toml')] }, { id: 'toml', deps: [] }, { id: 'tempfile', deps: [] },
  ]
  assert.deepEqual([...shipped(nodes, ['magenta'])].sort(), ['glib', 'gtk', 'magenta'])
})
