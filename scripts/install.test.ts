import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { connecting, type Places, install, menuEntry, places, programs, uninstall } from './install.ts'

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

/** An installation that stops at the programs, because their folder cannot be written to. */
function cutOff(built: Parameters<typeof install>[0], to: Places) {
  mkdirSync(dirname(to.app), { recursive: true })
  chmodSync(dirname(to.app), 0o555)
  assert.throws(() => install(built, to))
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
  assert.deepEqual(uninstall(to), { removed: all(to), changed: [], away: [] })
  assert.deepEqual(all(to).filter(existsSync), [])
  assert.ok(existsSync(design) && existsSync(other))
})

test('uninstalls nothing that it did not install', () => {
  const { to } = setUp()
  mkdirSync(join(to.app, '..'), { recursive: true })
  writeFileSync(to.app, 'something else')
  assert.deepEqual(uninstall(to).removed, [])
  assert.ok(existsSync(to.app))
})

test('finishes what was cut off halfway', () => {
  const { built, to } = setUp()
  cutOff(built, to)
  assert.ok(existsSync(to.icon) && !existsSync(to.app))
  assert.ok(!existsSync(to.entry), 'last, because a desktop hides an entry whose program is not there yet')
  chmodSync(dirname(to.app), 0o755)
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
  assert.deepEqual(uninstall(to).removed, [to.app, to.agent, to.icon])
  assert.deepEqual(all(to).filter(existsSync), [])
})

test('still knows its files when the data folder has moved', () => {
  const { built, home, to } = setUp()
  const moved = places(home, join(home, 'data'))
  install(built, to)
  install(built, moved)
  assert.deepEqual(all(moved).filter(existsSync), all(moved))
  assert.ok(!existsSync(to.entry) && !existsSync(to.icon), 'and leaves no second menu entry')
  assert.deepEqual(uninstall(to).removed, all(moved))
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

test('says how to connect Claude Code, and how to see that it worked', () => {
  const text = connecting({ agent: '/home/me/my programs/magenta-mcp' })
  assert.match(text, /^ {2}claude mcp add --transport stdio --scope user magenta -- "\/home\/me\/my programs\/magenta-mcp"$/m)
  // `claude mcp add` takes any path, also one that is not there.
  assert.match(text, /^ {2}claude mcp get magenta$/m)
  assert.match(text, /start Claude Code again/)
})

test('installs what cargo says it built, wherever that is', () => {
  const line = (name: string, executable: string | null) => JSON.stringify({ reason: 'compiler-artifact', target: { name }, executable })
  const output = [line('serde', null), line('magenta', '/elsewhere/magenta'), line('magenta-mcp', '/elsewhere/magenta-mcp'), '{"reason":"build-finished","success":true}', '']
  assert.deepEqual(programs(output.join('\n')), { app: '/elsewhere/magenta', agent: '/elsewhere/magenta-mcp' })
  assert.throws(() => programs(output.slice(0, 2).join('\n')), /not built/)
  assert.throws(() => programs(''), /npm run install-app/)
})

test('leaves a file alone that was changed after it was installed', () => {
  const { built, to } = setUp()
  install(built, to)
  writeFileSync(to.app, 'my own script')
  writeFileSync(built.agent, 'agent 2')
  assert.throws(() => install(built, to), (error: Error) => error.message.includes(to.app) && error.message.includes('Move it'))
  assert.equal(readFileSync(to.app, 'utf8'), 'my own script')
  assert.equal(readFileSync(to.agent, 'utf8'), 'agent 1', 'and updates nothing')
  assert.deepEqual(uninstall(to), { removed: [to.agent, to.icon, to.entry], changed: [to.app], away: [] })
  assert.equal(readFileSync(to.app, 'utf8'), 'my own script')
})

test('does not take a file for its own that it never got to', () => {
  const { built, to } = setUp()
  cutOff(built, to)
  chmodSync(dirname(to.app), 0o755)
  writeFileSync(to.agent, 'something else')
  assert.throws(() => install(built, to), /Move it/)
  uninstall(to)
  assert.equal(readFileSync(to.agent, 'utf8'), 'something else')
})

test('leaves nothing half written, and no file of the user behind', () => {
  const { built, home, to } = setUp()
  mkdirSync(dirname(to.app), { recursive: true })
  writeFileSync(`${to.app}.new`, 'mine')
  install(built, to)
  assert.equal(readFileSync(`${to.app}.new`, 'utf8'), 'mine')
  const files = readdirSync(home, { recursive: true, encoding: 'utf8' })
  assert.deepEqual(files.filter((name) => name.includes('.magenta-')), [])
})

test('knows its files when the data folder is reached through a link', () => {
  const { built, home, to } = setUp()
  install(built, to)
  const link = join(home, 'data')
  symlinkSync(join(home, '.local/share'), link)
  const linked = places(home, link)
  install(built, linked)
  assert.deepEqual(all(to).filter(existsSync), all(to))
  assert.equal(uninstall(linked).removed.length, 4)
})

test('still knows its files after a folder was moved behind a link', () => {
  for (const moved of ['.local/share', '.local/share/icons', '.local/bin', '.']) {
    const { built, home, to } = setUp()
    install(built, to)
    const folder = join(home, moved), elsewhere = join(home, '../elsewhere')
    renameSync(folder, elsewhere)
    symlinkSync(elsewhere, folder)
    for (const app of ['app 1', 'app 2']) {
      writeFileSync(built.app, app)
      install(built, places(home))
      assert.deepEqual(all(to).filter(existsSync), all(to), moved)
    }
    assert.equal(uninstall(places(home)).removed.length, 4, moved)
  }
})

test('still knows its programs when a link leads to another folder than before', () => {
  for (const undo of [false, true]) {
    const { built, home, to } = setUp()
    const bin = dirname(to.app), dotfiles = join(home, 'dotfiles'), moved = join(home, '.dotfiles')
    mkdirSync(dotfiles, { recursive: true })
    mkdirSync(dirname(bin))
    symlinkSync(dotfiles, bin)
    install(built, places(home))
    assert.match(readFileSync(to.entry, 'utf8'), new RegExp(`^TryExec=${to.app}$`, 'm'), 'the menu entry goes through the link too')
    rmSync(bin)
    renameSync(dotfiles, undo ? bin : moved)
    if (!undo) symlinkSync(moved, bin)
    writeFileSync(built.app, 'app 2')
    install(built, places(home))
    assert.equal(readFileSync(to.app, 'utf8'), 'app 2')
    assert.deepEqual(uninstall(places(home)), { removed: all(to), changed: [], away: [] })
    assert.deepEqual(all(to).filter(existsSync), [])
  }
})

test('remembers what it cannot reach at the moment', () => {
  const { built, home } = setUp()
  const disk = join(home, 'disk'), to = places(home, disk)
  install(built, to)
  renameSync(disk, `${disk} away`)
  assert.deepEqual(uninstall(to), { removed: [to.app, to.agent], changed: [], away: [to.icon, to.entry] })
  renameSync(`${disk} away`, disk)
  assert.deepEqual(uninstall(to).removed, [to.icon, to.entry])
  assert.ok(!existsSync(to.record))
})

test('says which list is damaged, and what to do', () => {
  const { built, to } = setUp()
  install(built, to)
  for (const text of ['', '["/a"]', '{"/a":"b"}', 'null']) {
    writeFileSync(to.record, text)
    for (const run of [() => install(built, to), () => uninstall(to)]) {
      assert.throws(run, (error: Error) => error.message.includes(to.record) && error.message.includes('Delete it'), text)
    }
  }
})

test('tells the desktop that there is a new icon', () => {
  const { built, to } = setUp()
  const theme = dirname(dirname(dirname(to.icon)))
  mkdirSync(theme, { recursive: true })
  const old = () => utimesSync(theme, 1, 1)
  const isNew = () => statSync(theme).mtimeMs > 1_000
  old()
  install(built, to)
  assert.ok(isNew(), 'or the icons that it remembers stay in use')
  old()
  uninstall(to)
  assert.ok(isNew())
})

test('tells the desktop so too when the icons are behind a link', () => {
  for (const linked of ['scalable', 'scalable/apps']) {
    const { built, home, to } = setUp()
    const theme = dirname(dirname(dirname(to.icon))), elsewhere = join(home, 'elsewhere')
    mkdirSync(elsewhere, { recursive: true })
    mkdirSync(dirname(join(theme, linked)), { recursive: true })
    symlinkSync(elsewhere, join(theme, linked))
    utimesSync(theme, 1, 1)
    install(built, places(home))
    assert.ok(statSync(theme).mtimeMs > 1_000, linked)
  }
})

test('starts the app by its whole path, whatever the folder is called', () => {
  const exec = (home: string) => /^Exec=(.*)$/m.exec(menuEntry(places(home)))?.[1]
  assert.equal(exec('/home/a'), '"/home/a/.local/bin/magenta"')
  assert.equal(exec('/home/a b'), '"/home/a b/.local/bin/magenta"')
  // GNOME looks for the program under the name as it is written here, with both signs. It reads an argument correctly.
  assert.equal(exec('/home/100%'), 'env "/home/100%%/.local/bin/magenta"')
  assert.equal(exec('/home/a$b'), '"/home/a\\\\$b/.local/bin/magenta"')
})
