// Puts the built app into the user's own folders, or takes it out again: npm run install-app, npm run uninstall-app.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { isatty } from 'node:tty'

type Built = { app: string, agent: string, icon: string }
/** Where each file goes, and the record of what was put there. */
export type Places = Built & { entry: string, record: string }
/** Each installed file with what it can hold, as hashes, so that nothing is replaced or removed that came from elsewhere. */
type Installed = Record<string, string[]>

/** The same place without links in its folders, some of which may not exist yet. Only to compare: a link can lead elsewhere later. */
function real(path: string): string {
  const folder = dirname(path)
  if (folder === path) return path
  return join(existsSync(folder) ? realpathSync(folder) : real(folder), basename(path))
}

export function places(home: string, data = ''): Places {
  const share = isAbsolute(data) ? data : join(home, '.local/share')
  return {
    app: join(home, '.local/bin/magenta'),
    agent: join(home, '.local/bin/magenta-mcp'),
    icon: join(share, 'icons/hicolor/scalable/apps/magenta.svg'),
    // The window calls itself "magenta". With the same name here, the desktop knows that they belong together.
    entry: join(share, 'applications/magenta.desktop'),
    // Always here, so that it is found again when the data folder has moved.
    record: join(home, '.local/share/magenta-installed.json'),
  }
}

/** The whole path, because a desktop does not always look in ~/.local/bin. */
export function menuEntry(to: Pick<Places, 'app'>, icon = 'magenta'): string {
  const text = (value: string) => value.replaceAll('\\', '\\\\')
  const argument = (value: string) => `"${value.replace(/["`$\\]/g, '\\$&').replaceAll('%', '%%')}"`
  // GNOME does not turn %% back into % in the name of the program, only in what comes after it.
  const start = to.app.includes('%') ? 'env ' : ''
  return `[Desktop Entry]
Type=Application
Name=Magenta
GenericName=Design App
Comment=Draw together with your coding agent
Exec=${start}${text(argument(to.app))}
TryExec=${text(to.app)}
Icon=${icon}
Categories=Graphics;
Keywords=design;draw;ui;agent;
StartupWMClass=magenta
SingleMainWindow=true
`
}

/** What to do so that agents can draw. `claude mcp add` does not look whether the program is there. */
export const connecting = ({ agent }: Pick<Places, 'agent'>): string => `To let Claude Code draw in it, run this once:
  claude mcp add --transport stdio --scope user magenta -- "${agent}"

Then start Claude Code again. This shows whether it is connected:
  claude mcp get magenta`

/** The programs in what `cargo build --message-format=json` writes. The user can have set another folder for them. */
export function programs(output: string): { app: string, agent: string } {
  const messages = output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
  const find = (name: string): string => {
    const path = messages.find((message) => message.executable && message.target.name === name)?.executable
    if (!path) throw new Error(`${name} was not built, so nothing was installed. Start this with npm run install-app, and see above for what went wrong.`)
    return path
  }
  return { app: find('magenta'), agent: find('magenta-mcp') }
}

const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

/** What Magenta put at this place, also if it was reached in another way then. */
const known = (installed: Installed, path: string) => Object.keys(installed).filter((other) => real(other) === real(path)).flatMap((other) => installed[other]!)

/** Whether there is nothing at this place, a file as Magenta left it, or something else, such as a link that leads nowhere. */
function at(path: string, installed: Installed): 'nothing' | 'ours' | 'other' {
  const found = lstatSync(path, { throwIfNoEntry: false })
  if (!found) return 'nothing'
  return found.isFile() && known(installed, path).includes(hash(readFileSync(path))) ? 'ours' : 'other'
}

function readRecord({ record }: Places): Installed {
  if (!existsSync(record)) return {}
  const damaged = `${record} is damaged, so Magenta does not know which files are its own. Delete it, and the files that the next try names.`
  let read: unknown
  try { read = JSON.parse(readFileSync(record, 'utf8')) } catch { throw new Error(damaged) }
  if (typeof read !== 'object' || !read || Array.isArray(read) || !Object.values(read).every(Array.isArray)) throw new Error(damaged)
  return read as Installed
}

/** A desktop remembers its icons until this folder has a new date. */
function changed(path: string) {
  const inTheme = '/scalable/apps/magenta.svg'
  if (path.endsWith(inTheme)) utimesSync(path.slice(0, -inTheme.length), new Date(), new Date())
}

/** Next to the old file and then in its place, because a program that runs cannot be written to. */
function put(path: string, bytes: Buffer | string, mode = 0o644) {
  mkdirSync(dirname(path), { recursive: true })
  const folder = mkdtempSync(join(dirname(path), '.magenta-')), next = join(folder, 'next')
  try {
    writeFileSync(next, bytes, { mode, flush: true })
    renameSync(next, path)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  changed(path)
}

/** Removes files that are as Magenta left them. `away` are those whose folder is gone, such as on a disk that is not there now. */
function remove(installed: Installed) {
  const done = { removed: [] as string[], changed: [] as string[], away: [] as string[] }
  for (const path of Object.keys(installed)) {
    if (!existsSync(dirname(path))) { done.away.push(path); continue }
    const found = at(path, installed)
    if (found === 'other') done.changed.push(path)
    if (found !== 'ours') continue
    rmSync(path)
    changed(path)
    done.removed.push(path)
  }
  return done
}

const only = (installed: Installed, paths: string[]): Installed => Object.fromEntries(paths.map((path) => [path, installed[path]!]))
const save = (to: Places, installed: Installed) => put(to.record, JSON.stringify(installed))

export function install(built: Built, to: Places): void {
  const missing = Object.values(built).find((path) => !existsSync(path))
  if (missing) throw new Error(`${missing} is missing. Run npm run install-app, which builds it first.`)
  const bytes = { app: readFileSync(built.app), agent: readFileSync(built.agent), icon: readFileSync(built.icon), entry: menuEntry(to) }
  const names = ['app', 'agent', 'icon', 'entry'] as const, before = readRecord(to)
  const taken = names.map((name) => to[name]).find((path) => at(path, before) === 'other')
  if (taken) throw new Error(`${taken} is already there, and it is not what Magenta installed. Move it away and try again.`)
  const now: Installed = Object.fromEntries(names.map((name) => [to[name], [hash(bytes[name])]]))
  // Before the files, so that they are known if this is cut off. Until the end, each can be the old or the new one.
  save(to, { ...before, ...Object.fromEntries(Object.entries(now).map(([path, hashes]) => [path, [...known(before, path), ...hashes]])) })
  put(to.icon, bytes.icon)
  put(to.app, bytes.app, 0o755)
  put(to.agent, bytes.agent, 0o755)
  // Last, because a desktop hides an entry whose program is not there yet.
  put(to.entry, bytes.entry)
  // What an earlier version put in a data folder that has moved since.
  const current = names.map((name) => real(to[name]))
  const old = only(before, Object.keys(before).filter((path) => !current.includes(real(path))))
  save(to, { ...only(old, remove(old).away), ...now })
}

/** Says what it did with each file that was installed. */
export function uninstall(to: Places): ReturnType<typeof remove> {
  const installed = readRecord(to), done = remove(installed)
  if (done.away.length) save(to, only(installed, done.away))
  else rmSync(to.record, { force: true })
  return done
}

// Not `import.meta.main`, which Node has only since 24.2. The path can go through a link.
if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const to = places(homedir(), process.env.XDG_DATA_HOME)
  try {
    if (process.argv[2] === '--remove') {
      const { removed, changed, away } = uninstall(to)
      const say = (what: string, paths: string[]) => { if (paths.length) console.log(`${what}\n  ${paths.join('\n  ')}`) }
      say('Removed:', removed)
      say('Left alone, because they were changed after Magenta installed them:', changed)
      say('Not there now. If they are on another disk, connect it and run this again:', away)
      console.log(removed.length ? 'Your designs are still there.' : 'Nothing was removed.')
    } else {
      // Not `process.stdin`, which makes reading fail while cargo is still busy.
      const output = isatty(0) ? '' : readFileSync(0, 'utf8')
      install({ ...programs(output), icon: join(import.meta.dirname, '../assets/icon/magenta.svg') }, to)
      console.log(`Magenta is in your app menu. If it is open, close it and open it again to get this version.

${connecting(to)}`)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
