// Makes packages that others can install. `npm run package` makes a .deb and a Flatpak, in the image of the Dockerfile. With a folder, it
// only puts the files there as they are on a computer, which is what PKGBUILD does for Arch.
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { menuEntry, programs } from './install.ts'
import { thirdParty } from './licenses.ts'

type Parts = { app: string, agent: string, icon: string, license: string }

const PLACES = {
  app: '/usr/bin/magenta', agent: '/usr/bin/magenta-mcp', icon: '/usr/share/icons/hicolor/scalable/apps/magenta.svg', license: '/usr/share/licenses/magenta/LICENSE',
}

/** The id of the app, by which Flatpak and the desktop know it. */
export const FLATPAK = 'io.github.rahulgope45.Magenta'
/** The runtime with GTK and WebKit. Each GNOME version gets fixes for about a year, so this has to go up with them. */
const GNOME = '51'
/** All that it may reach. Other files come through the windows of the desktop. No network, because it needs none. */
const ALLOWED = ['--socket=wayland', '--socket=fallback-x11', '--share=ipc', '--device=dri', '--filesystem=~/Magenta:create']

/** Puts all files in a new or empty folder that stands for the whole computer. */
export function layOut(parts: Parts, notices: string, root: string): void {
  // What else is there would get other permissions, and end up in the package.
  if (existsSync(root) && readdirSync(root).length) throw new Error(`${root} is not empty. Give a new folder, or an empty one.`)
  const put = (place: string, bytes: Buffer | string) => {
    const path = join(root, place)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes)
  }
  for (const name of ['app', 'agent', 'icon', 'license'] as const) put(PLACES[name], readFileSync(parts[name]))
  put('/usr/share/applications/magenta.desktop', menuEntry(PLACES))
  put('/usr/share/licenses/magenta/THIRD-PARTY', notices)
  // Whatever the person who builds it usually gives to new files.
  chmodSync(root, 0o755)
  for (const one of readdirSync(root, { recursive: true, withFileTypes: true })) chmodSync(join(one.parentPath, one.name), one.isDirectory() || one.parentPath.endsWith('/usr/bin') ? 0o755 : 0o644)
}

/** What dpkg wants to know. The size is in bytes. */
export const control = ({ version, architecture, depends, size }: { version: string, architecture: string, depends: string, size: number }) => `Package: magenta
Version: ${version}
Architecture: ${architecture}
Maintainer: Rahul Gope <rahulgope45@users.noreply.github.com>
Installed-Size: ${Math.ceil(size / 1024)}
Depends: ${depends}
Recommends: webp-pixbuf-loader
Section: graphics
Priority: optional
Homepage: https://github.com/rahulgope45/Magenta
Description: Design app shared by you and your coding agent
 Draw screens by hand or let an agent such as Claude Code draw in the design
 that you have open. Everything stays on your computer, as plain files.
`

/** Copies the files of a package into a folder that Flatpak can make a package of. `flatpak build-init` would want the whole SDK for it. */
export function forFlatpak(root: string, to: string, architecture = 'x86_64'): void {
  const files = join(to, 'files'), share = join(files, 'share')
  cpSync(join(root, 'usr'), files, { recursive: true })
  // Flatpak only shows the desktop what has the id as its name.
  renameSync(join(share, 'icons/hicolor/scalable/apps/magenta.svg'), join(share, `icons/hicolor/scalable/apps/${FLATPAK}.svg`))
  renameSync(join(share, 'licenses/magenta'), join(share, 'licenses', FLATPAK))
  rmSync(join(share, 'applications/magenta.desktop'))
  writeFileSync(join(share, `applications/${FLATPAK}.desktop`), menuEntry({ app: '/app/bin/magenta' }, FLATPAK), { mode: 0o644 })
  const of = (name: string) => `org.gnome.${name}/${architecture}/${GNOME}`
  writeFileSync(join(to, 'metadata'), `[Application]\nname=${FLATPAK}\nruntime=${of('Platform')}\nsdk=${of('Sdk')}\n`)
}

/** Makes a Flatpak of a folder with all files, and gives back its name. */
function flatpak(root: string, version: string, to: string): string {
  const work = mkdtempSync(join(tmpdir(), 'magenta-flatpak-'))
  try {
    const run = (...args: string[]) => execFileSync('flatpak', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
    const architecture = run('--default-arch').trim(), build = join(work, 'build'), repo = join(work, 'repo')
    forFlatpak(root, build, architecture)
    run('build-finish', build, '--command=magenta', ...ALLOWED)
    // The sandbox is only for looking at the icon, which is our own, and there is none inside Docker.
    run('build-export', '--disable-sandbox', repo, build, 'stable')
    mkdirSync(to, { recursive: true })
    const file = join(to, `magenta_${version}_${architecture}.flatpak`)
    run('build-bundle', '--runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo', repo, file, FLATPAK, 'stable')
    return file
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** Makes a .deb of a folder with all files, and gives back its name. */
function deb(root: string, version: string, to: string): string {
  const work = mkdtempSync(join(tmpdir(), 'magenta-deb-'))
  try {
    // Finds out which packages have the libraries that the programs use, and from which version on. It only runs next to a file like this one.
    mkdirSync(join(work, 'debian'))
    writeFileSync(join(work, 'debian/control'), 'Source: magenta\n\nPackage: magenta\nArchitecture: any\n')
    const found = execFileSync('dpkg-shlibdeps', ['-O', join(root, PLACES.app), join(root, PLACES.agent)], { cwd: work, encoding: 'utf8' })
    const architecture = execFileSync('dpkg', ['--print-architecture'], { encoding: 'utf8' }).trim()
    const size = readdirSync(root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).reduce((all, one) => all + statSync(join(one.parentPath, one.name)).size, 0)
    // Debian has licenses at a place of its own.
    const copyright = join(root, 'usr/share/doc/magenta/copyright')
    mkdirSync(dirname(copyright), { recursive: true, mode: 0o755 })
    cpSync(join(root, PLACES.license), copyright)
    mkdirSync(join(root, 'DEBIAN'), { mode: 0o755 })
    writeFileSync(join(root, 'DEBIAN/control'), control({ version, architecture, depends: found.replace(/^shlibs:Depends=/, '').trim(), size }))
    mkdirSync(to, { recursive: true })
    const file = join(to, `magenta_${version}_${architecture}.deb`)
    execFileSync('dpkg-deb', ['--root-owner-group', '-Zxz', '--build', root, file], { stdio: ['ignore', 'ignore', 'inherit'] })
    return file
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const project = join(import.meta.dirname, '..'), folder = process.argv[2]
  const { version } = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')) as { version: string }
  const root = folder ?? mkdtempSync(join(tmpdir(), 'magenta-root-'))
  try {
    const parts = { ...programs(readFileSync(0, 'utf8')), icon: join(project, 'assets/icon/magenta.svg'), license: join(project, 'LICENSE') }
    layOut(parts, thirdParty(project), root)
    if (folder) console.log(`The files are in ${root}.`)
    // The .deb comes last, because it adds files of its own.
    else for (const make of [flatpak, deb]) console.log(`Made ${make(root, version, join(project, 'target/packages'))}`)
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT' && /dpkg|flatpak/.test(String((error as NodeJS.ErrnoException).path))
    console.error(missing ? 'This needs flatpak and the tools of Debian or Ubuntu. Run it in the image of the Dockerfile, as it says at its top.' : error instanceof Error ? error.message : error)
    process.exitCode = 1
  } finally {
    if (!folder) rmSync(root, { recursive: true, force: true })
  }
}
