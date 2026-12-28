import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { control, FLATPAK, forFlatpak, layOut } from './package.ts'

function laidOut() {
  const from = mkdtempSync(join(tmpdir(), 'magenta-package-')), root = join(from, 'root')
  const built = { app: join(from, 'app'), agent: join(from, 'agent'), icon: join(from, 'icon.svg'), license: join(from, 'LICENSE') }
  for (const [name, path] of Object.entries(built)) { writeFileSync(path, name); chmodSync(path, 0o600) }
  layOut(built, 'what others wrote', root)
  return root
}
const files = (root: string) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name).slice(root.length)).sort()

test('a package has the programs, the menu entry, the icon and the licenses', () => {
  const root = laidOut()
  assert.deepEqual(files(root), [
    '/usr/bin/magenta', '/usr/bin/magenta-mcp', '/usr/share/applications/magenta.desktop', '/usr/share/icons/hicolor/scalable/apps/magenta.svg',
    '/usr/share/licenses/magenta/LICENSE', '/usr/share/licenses/magenta/THIRD-PARTY',
  ])
  assert.equal(readFileSync(join(root, 'usr/bin/magenta-mcp'), 'utf8'), 'agent')
  assert.match(readFileSync(join(root, 'usr/share/applications/magenta.desktop'), 'utf8'), /^Exec="\/usr\/bin\/magenta"\nTryExec=\/usr\/bin\/magenta$/m)
})
test('everyone can read it, and start the programs', () => {
  const root = laidOut()
  for (const file of files(root)) assert.equal(statSync(join(root, file)).mode & 0o777, file.startsWith('/usr/bin/') ? 0o755 : 0o644, file)
  for (const folder of ['usr', 'usr/share/icons/hicolor/scalable']) assert.equal(statSync(join(root, folder)).mode & 0o777, 0o755, folder)
})
test('a folder with other files in it stays as it is', () => {
  const root = mkdtempSync(join(tmpdir(), 'magenta-package-')), own = join(root, 'own.sh'), folder = join(root, 'private')
  writeFileSync(own, 'mine')
  chmodSync(own, 0o700)
  mkdirSync(folder, { mode: 0o700 })
  assert.throws(() => layOut({ app: own, agent: own, icon: own, license: own }, '', root), /is not empty. Give a new folder/)
  assert.deepEqual(readdirSync(root).sort(), ['own.sh', 'private'])
  for (const path of [own, folder]) assert.equal(statSync(path).mode & 0o777, 0o700, path)
})
test('a Flatpak has the same files, with its id as the name of the entry and the icon', () => {
  const root = laidOut(), to = mkdtempSync(join(tmpdir(), 'magenta-package-'))
  forFlatpak(root, to)
  assert.deepEqual(files(to), [
    '/files/bin/magenta', '/files/bin/magenta-mcp', `/files/share/applications/${FLATPAK}.desktop`, `/files/share/icons/hicolor/scalable/apps/${FLATPAK}.svg`,
    `/files/share/licenses/${FLATPAK}/LICENSE`, `/files/share/licenses/${FLATPAK}/THIRD-PARTY`, '/metadata',
  ])
  assert.equal(statSync(join(to, 'files/bin/magenta-mcp')).mode & 0o777, 0o755)
  const entry = readFileSync(join(to, `files/share/applications/${FLATPAK}.desktop`), 'utf8')
  for (const line of ['Exec="/app/bin/magenta"', `Icon=${FLATPAK}`, 'StartupWMClass=magenta']) assert.ok(entry.split('\n').includes(line), line)
  assert.match(readFileSync(join(to, 'metadata'), 'utf8'), /^\[Application\]\nname=(.+)\nruntime=org\.gnome\.Platform\/x86_64\/\d+\nsdk=org\.gnome\.Sdk\/x86_64\/\d+\n$/)
  assert.equal(files(root).length, 6, 'the .deb is made of the same folder')
})
test('the id of the Flatpak is the one of the app', () => {
  assert.equal(FLATPAK, JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')).identifier)
})
test('an AppImage starts the app from the folder that WebKit needs, or the side of the agent', () => {
  const root = mkdtempSync(join(tmpdir(), 'magenta package ')), start = join(root, 'AppRun')
  for (const folder of ['usr/bin', 'apprun-hooks']) mkdirSync(join(root, folder), { recursive: true })
  cpSync(new URL('../packaging/appimage/AppRun', import.meta.url), start)
  writeFileSync(join(root, 'apprun-hooks/linuxdeploy-plugin-gtk.sh'), 'export GTK_THEME=Adwaita GDK_BACKEND=x11\n')
  writeFileSync(join(root, 'usr/bin/magenta'), '#!/bin/sh\necho "app $1 in $PWD, $GTK_THEME, $GDK_BACKEND${MAGENTA_DIR:+, designs in $MAGENTA_DIR}"\n', { mode: 0o755 })
  writeFileSync(join(root, 'usr/bin/magenta-mcp'), '#!/bin/sh\necho "agent in $PWD, $GTK_THEME"\n', { mode: 0o755 })
  const run = (args: string[], more = {}) => execFileSync(start, args, { cwd: '/', encoding: 'utf8', env: { PATH: process.env.PATH, ...more } }).trim()
  assert.equal(run(['x']), `app x in ${root}/usr, Adwaita, x11,wayland`)
  assert.equal(run([], { GDK_BACKEND: 'wayland' }), `app  in ${root}/usr, Adwaita, wayland`)
  assert.equal(run(['magenta-mcp']), 'agent in /,', 'the folder where the agent works')
  // From where the user is, and not from inside the AppImage.
  const designs = (MAGENTA_DIR: string) => run([], { MAGENTA_DIR }).split(', designs in ')[1]
  assert.equal(designs('tmp/my designs'), '//tmp/my designs')
  assert.equal(designs('/tmp/designs'), '/tmp/designs')
  assert.equal(designs(''), undefined, 'the usual folder')
})
test('the .deb says what it is and what it needs', () => {
  const text = control({ version: '1.2.3', architecture: 'amd64', depends: 'libc6 (>= 2.34), libgtk-3-0', size: 2_049 })
  for (const line of ['Package: magenta', 'Version: 1.2.3', 'Architecture: amd64', 'Depends: libc6 (>= 2.34), libgtk-3-0', 'Recommends: webp-pixbuf-loader', 'Installed-Size: 3']) assert.ok(text.split('\n').includes(line), line)
  assert.match(text, /^Maintainer: .+ <.+@.+>$/m)
  assert.ok(text.endsWith('\n') && !text.includes('\n\n'), 'dpkg reads one paragraph')
})
