import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const read = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8')
const { version } = JSON.parse(read('package.json')) as { version: string }

test('Magenta has one version, whoever is asked', () => {
  assert.match(version, /^\d+\.\d+\.\d+$/)
  assert.equal(/^\[workspace\.package\]\n(?:.+\n)*?version = "(.+)"$/m.exec(read('Cargo.toml'))?.[1], version, 'Cargo.toml')
  for (const crate of ['crates/core', 'crates/store', 'crates/agent', 'src-tauri']) assert.match(read(`${crate}/Cargo.toml`), /^version\.workspace = true$/m, crate)
  assert.match(read('packaging/arch/PKGBUILD'), new RegExp(`^pkgver=${version}$`, 'm'), 'PKGBUILD')
  // Tauri looks it up there itself.
  assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version, '../package.json')
})
test('the lock files have it too, or a build with --locked fails', () => {
  const lock = JSON.parse(read('package-lock.json'))
  assert.deepEqual([lock.version, lock.packages[''].version], [version, version], 'Run npm install.')
  const own = [...read('Cargo.lock').matchAll(/^name = "(magenta(?:-\w+)?)"\nversion = "(.+)"$/gm)].map(([, name, version]) => [name, version])
  assert.deepEqual(own, ['magenta', 'magenta-agent', 'magenta-core', 'magenta-store'].map((name) => [name, version]), 'Run cargo check.')
})
