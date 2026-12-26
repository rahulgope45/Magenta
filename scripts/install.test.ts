import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { type Places, install, menuEntry, places, uninstall } from './install.ts'

/** A project that was built, and an empty home folder. */
function setUp() {
  const root = mkdtempSync(join(tmpdir(), 'magenta-install-'))
  const built = { app: join(root, 'built-app'), agent: join(root, 'built-agent'), icon: join(root, 'icon.svg') }
  writeFileSync(built.app, 'app 1')
  writeFileSync(built.agent, 'agent 1')
  writeFileSync(built.icon, '<svg/>')
  for (const program of [built.app, built.agent]) chmodSync(program, 0o755)
  return { built, home: join(root, 'home'), to: places(join(root, 'home')) }
}

const all = (to: Places) => [to.app, to.agent, to.icon, to.entry]

test('installs the two programs, the icon and the menu entry', () => {
  const { built, home, to } = setUp()
  install(built, to)
  assert.deepEqual(all(to), [
    join(home, '.local/bin/magenta'),
    join(home, '.local/bin/magenta-mcp'),
    join(home, '.local/share/icons/hicolor/scalable/apps/magenta.svg'),
    join(home, '.local/share/applications/magenta.desktop'),
  ])
  assert.equal(readFileSync(to.app, 'utf8'), 'app 1')
  assert.equal(readFileSync(to.agent, 'utf8'), 'agent 1')
  assert.equal(statSync(to.app).mode & 0o111, 0o111, 'can be started')
  assert.equal(readFileSync(to.icon, 'utf8'), '<svg/>')
  assert.match(readFileSync(to.entry, 'utf8'), /^Name=Magenta$/m)
})

test('uses the data folder that the system names', () => {
  assert.equal(places('/home/a', '/data').entry, '/data/applications/magenta.desktop')
  assert.equal(places('/home/a', '').entry, '/home/a/.local/share/applications/magenta.desktop')
  assert.equal(places('/home/a', 'relative').entry, '/home/a/.local/share/applications/magenta.desktop', 'only a whole path counts')
})

test('updates what it installed before, also while the app runs', () => {
  const { built, to } = setUp()
  install(built, to)
  const running = statSync(to.app).ino
  writeFileSync(built.app, 'app 2')
  install(built, to)
  assert.equal(readFileSync(to.app, 'utf8'), 'app 2')
  assert.notEqual(statSync(to.app).ino, running, 'a new file, because a running program cannot be written to')
  assert.deepEqual(readdirSync(join(to.app, '..')).sort(), ['magenta', 'magenta-mcp'], 'nothing is left over')
})

test('never replaces a file that it did not install', () => {
  for (const which of ['app', 'agent', 'icon', 'entry'] as const) {
    const { built, to } = setUp()
    mkdirSync(join(to[which], '..'), { recursive: true })
    writeFileSync(to[which], 'something else')
    assert.throws(() => install(built, to), (error: Error) => error.message.includes(to[which]) && error.message.includes('Move it'))
    assert.equal(readFileSync(to[which], 'utf8'), 'something else')
    assert.deepEqual(all(to).filter(existsSync), [to[which]], 'and installs nothing')
  }
})

test('never replaces a link that leads nowhere at the moment', () => {
  const { built, to } = setUp()
  mkdirSync(join(to.app, '..'), { recursive: true })
  symlinkSync('/not/mounted/magenta', to.app)
  assert.throws(() => install(built, to), /Move it/)
  assert.equal(readlinkSync(to.app), '/not/mounted/magenta')
})

test('changes nothing when the app was not built', () => {
  const { built, to } = setUp()
  assert.throws(() => install({ ...built, agent: '/nowhere/magenta-mcp' }, to), /npm run install-app/)
  assert.deepEqual(all(to).filter(existsSync), [])
})

test('uninstalls only its own four files', () => {
  const { built, home, to } = setUp()
  install(built, to)
  const design = join(home, 'Magenta', 'Mine.json')
  const other = join(home, '.local/bin/other')
  mkdirSync(join(design, '..'))
  writeFileSync(design, '{}')
  writeFileSync(other, 'other')
  assert.deepEqual(uninstall(to), all(to))
  assert.deepEqual(all(to).filter(existsSync), [])
  assert.ok(existsSync(design) && existsSync(other))
})

test('uninstalls nothing that it did not install', () => {
  const { to } = setUp()
  mkdirSync(join(to.app, '..'), { recursive: true })
  writeFileSync(to.app, 'something else')
  assert.deepEqual(uninstall(to), [])
  assert.ok(existsSync(to.app))
})

test('finishes what was cut off halfway', () => {
  const { built, to } = setUp()
  // A folder in the place of the last program stops it there.
  mkdirSync(`${to.agent}.new`, { recursive: true })
  assert.throws(() => install(built, to))
  assert.ok(existsSync(to.app) && !existsSync(to.agent))
  rmSync(`${to.agent}.new`, { recursive: true })
  install(built, to)
  assert.deepEqual(all(to).filter(existsSync), all(to))
})

test('still knows its files when the menu entry is gone', () => {
  const { built, to } = setUp()
  install(built, to)
  rmSync(to.entry)
  install(built, to)
  assert.deepEqual(all(to).filter(existsSync), all(to), 'installs again')
  rmSync(to.entry)
  assert.deepEqual(uninstall(to), [to.app, to.agent, to.icon])
  assert.deepEqual(all(to).filter(existsSync), [])
})

test('still knows its files when the data folder has moved', () => {
  const { built, home, to } = setUp()
  const moved = places(home, join(home, 'data'))
  install(built, to)
  install(built, moved)
  assert.deepEqual(all(moved).filter(existsSync), all(moved))
  assert.ok(!existsSync(to.entry) && !existsSync(to.icon), 'and leaves no second menu entry')
  assert.deepEqual(uninstall(to), all(moved))
  assert.deepEqual(all(moved).filter(existsSync), [])
})

test('leaves nothing of its own behind', () => {
  const { built, home, to } = setUp()
  install(built, to)
  uninstall(to)
  const left = readdirSync(home, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory())
  assert.deepEqual(left.map(({ name }) => name), [])
})

test('runs as a command, also through a link to the project', () => {
  const { built, home, to } = setUp()
  install(built, to)
  const link = join(home, 'project')
  symlinkSync(join(import.meta.dirname, '..'), link)
  const said = execFileSync(process.execPath, [join(link, 'scripts/install.ts'), '--remove'], { env: { HOME: home }, encoding: 'utf8' })
  assert.match(said, /^Removed:/)
  assert.deepEqual(all(to).filter(existsSync), [])
})

test('builds in the folder that it installs from', () => {
  const { scripts } = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'))
  for (const name of ['start', 'install-app']) assert.match(scripts[name], /cargo build .*--target-dir target /, name)
})

test('starts the app by its whole path, whatever the folder is called', () => {
  const exec = (home: string) => /^Exec=(.*)$/m.exec(menuEntry(places(home)))?.[1]
  assert.equal(exec('/home/a'), '"/home/a/.local/bin/magenta"')
  assert.equal(exec('/home/a b'), '"/home/a b/.local/bin/magenta"')
  // GNOME looks for the program under the name as it is written here, with both signs. It reads an argument correctly.
  assert.equal(exec('/home/100%'), 'env "/home/100%%/.local/bin/magenta"')
  assert.equal(exec('/home/a$b'), '"/home/a\\\\$b/.local/bin/magenta"')
})
